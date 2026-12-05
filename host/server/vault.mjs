import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { constants, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileCredentialRedactor, redactFields } from '../runtime/vault-redaction.mjs';

const SCHEMA = 'rokbot-vault/v1';
const NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const BOT = /^[A-Za-z0-9_-]{1,128}$/;
const ID = /^[a-f0-9-]{36}$/;
const AUDIT_LIMIT = 1000;
const MAX_ENTRIES = 100;
const MAX_BYTES = 48 * 1024;
const MAX_FILE = 4 * 1024 * 1024;
const KEY_PATH = '/rokbot-vault-key/vault.key';
const REF_PREFIX = 'ROKBOT_VAULT_REF_V1:';
const AUDIT_OPS = new Set(['create', 'rotate', 'permissions', 'delete', 'card-create', 'card-rotate']);

export class VaultError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function requireThat(ok, message, status = 400) { if (!ok) throw new VaultError(status, message); }
const missingKey = () => new VaultError(503, '凭证保险箱不可用：主密钥缺失或无效。请恢复该实例原有的密钥。');
const badData = () => new VaultError(503, '凭证保险箱不可用：数据损坏或主密钥不匹配。');
const mac = (key, domain, value = '') => createHmac('sha256', key).update(domain + '\0').update(value).digest();
const hexMac = (key, domain, value) => mac(key, domain, value).toString('hex');
const sameMac = (actual, expected) => typeof actual === 'string' && /^[a-f0-9]{64}$/.test(actual) &&
  timingSafeEqual(Buffer.from(actual, 'hex'), expected);
const snapshotBody = ({ entries, audit }) => JSON.stringify([entries, audit]);
const to64 = bytes => bytes.toString('base64');
const from64 = text => Buffer.from(text, 'base64');
const binding = (entry, domain) => Buffer.from(JSON.stringify([SCHEMA, domain, entry.id, entry.name, entry.type,
  entry.purpose, entry.allowedBots, entry.createdAt, entry.updatedAt, entry.fingerprint, entry.card]));

function encrypt(key, bytes, aad) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return { nonce: to64(nonce), tag: to64(cipher.getAuthTag()), ciphertext: to64(ciphertext) };
}
function decrypt(key, { nonce, tag, ciphertext }, aad) {
  const iv = from64(nonce), authTag = from64(tag);
  if (iv.length !== 12 || authTag.length !== 16) throw badData();
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(from64(ciphertext)), decipher.final()]);
}
function encryptedEntry(key, metadata, value) {
  const dek = randomBytes(32);
  try {
    return { ...metadata, wrappedKey: encrypt(key, dek, binding(metadata, 'key')),
      sealed: encrypt(dek, Buffer.from(value), binding(metadata, 'value')) };
  } finally { dek.fill(0); }
}
function decryptedValue(key, entry) {
  const dek = decrypt(key, entry.wrappedKey, binding(entry, 'key'));
  try { return decrypt(dek, entry.sealed, binding(entry, 'value')).toString('utf8'); }
  finally { dek.fill(0); }
}

function signature(path) {
  try {
    const info = lstatSync(path, { bigint: true });
    if (!info.isFile()) return 'invalid';
    return `${info.dev}:${info.ino}:${info.ctimeNs}:${info.mtimeNs}:${info.size}`;
  } catch (error) { if (error.code === 'ENOENT') return 'missing'; throw error; }
}
function readPrivate(path, maxBytes, { key = false } = {}) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd); // Validate the opened inode, not a second path lookup.
    if (!info.isFile() || (info.mode & 0o777) !== 0o600 || info.size > maxBytes ||
        (key && info.uid !== process.getuid?.())) throw new Error('Invalid private file');
    return readFileSync(fd);
  } finally { closeSync(fd); }
}
function readKey(path) {
  try {
    const key = readPrivate(path, 32, { key: true });
    if (key.length !== 32) throw missingKey();
    return key;
  } catch { throw missingKey(); }
}
function writePrivate(directory, path, data) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const tmp = join(directory, `${randomUUID()}.tmp`);
  try {
    const fd = openSync(tmp, 'wx', 0o600);
    try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, path);
    const dirFd = openSync(directory, 'r');
    try { fsyncSync(dirFd); } finally { closeSync(dirFd); }
  } finally { try { unlinkSync(tmp); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
}

const publicEntry = ({ id, name, type, purpose, allowedBots, createdAt, updatedAt, fingerprint }) =>
  ({ id, name, type, purpose, allowedBots: Array.isArray(allowedBots) ? allowedBots.slice() : allowedBots, createdAt, updatedAt, fingerprint });
const allowed = (entry, bot) => entry.allowedBots === '*' || entry.allowedBots.includes(bot);
function bots(value) {
  requireThat(value === '*' || (Array.isArray(value) && value.length <= 100 && value.every(id => typeof id === 'string' && BOT.test(id))),
    '允许使用的 Bot 必须是 ID 列表或 *。');
  return value === '*' ? value : [...new Set(value)].sort();
}
function details(input) {
  const type = input.type ?? 'generic';
  const purpose = input.purpose ?? '';
  requireThat(typeof type === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(type), '类型格式无效。');
  requireThat(typeof purpose === 'string' && purpose.length <= 240 && !/[\u0000-\u001f\u007f]/.test(purpose), '用途说明无效。');
  return { type, purpose };
}
function checkValue(value) {
  requireThat(typeof value === 'string' && value.isWellFormed() && Buffer.byteLength(value) >= 8 &&
    Buffer.byteLength(value) <= 4096 && !value.includes('\0'), '凭证值必须为 8–4096 字节，不能含 NUL。');
}
const validAudit = row => row && AUDIT_OPS.has(row.operation) && typeof row.time === 'string' &&
  NAME.test(row.name) && (row.botId === undefined || BOT.test(row.botId));
const safeAudit = ({ time, operation, name, botId }) => ({ time, operation, name, ...(botId ? { botId } : {}) });

// The management process is the only writer (including card RPC). Readers compare file identities;
// atomic rename gives each process an entire old or new snapshot, never a partial write.
export class Vault {
  #cache;
  #formats;
  constructor(dataDir, { keyFile = process.env.ROKBOT_VAULT_KEY_FILE || KEY_PATH,
    formats = process.env.ROKBOT_VAULT_DETECT ?? 'github,openai,aws' } = {}) {
    this.directory = join(dataDir, 'vault');
    this.file = join(this.directory, 'vault.json');
    this.keyFile = keyFile;
    this.#formats = formats.split(',').map(name => name.trim().toLowerCase());
  }
  #read({ requireKey = true } = {}) {
    let dataSig, keySig;
    try { dataSig = signature(this.file); keySig = signature(this.keyFile); }
    catch { throw badData(); }
    if ((requireKey || dataSig !== 'missing') && ['missing', 'invalid'].includes(keySig)) throw missingKey();
    if (this.#cache?.dataSig === dataSig && this.#cache.keySig === keySig) return this.#cache;
    const empty = { entries: [], audit: [] };
    if (!requireKey && dataSig === 'missing' && ['missing', 'invalid'].includes(keySig)) {
      return this.#cache = { ...empty, dataSig, keySig, redact: compileCredentialRedactor([], this.#formats) };
    }
    const key = readKey(this.keyFile);
    try {
      const data = dataSig === 'missing' ? empty : JSON.parse(readPrivate(this.file, MAX_FILE).toString('utf8'));
      if (data !== empty && (data.schema !== SCHEMA || !sameMac(data.keyCheck, mac(key, SCHEMA)) ||
          !sameMac(data.integrity, mac(key, 'vault-snapshot/v1', snapshotBody(data))))) throw badData();
      if (!Array.isArray(data.entries) || data.entries.length > MAX_ENTRIES || !Array.isArray(data.audit) ||
          data.audit.length > AUDIT_LIMIT || !data.audit.every(validAudit)) throw badData();
      const entries = data.entries.map(entry => {
        if (!ID.test(entry.id) || !NAME.test(entry.name)) throw badData();
        const value = decryptedValue(key, entry);
        checkValue(value);
        return { ...entry, value };
      });
      if (new Set(entries.map(entry => entry.name)).size !== entries.length ||
          entries.reduce((total, entry) => total + Buffer.byteLength(entry.value), 0) > MAX_BYTES) throw badData();
      return this.#cache = { entries, audit: data.audit, dataSig, keySig,
        redact: compileCredentialRedactor(entries, this.#formats) };
    } catch { throw badData(); }
    finally { key.fill(0); }
  }
  redactor({ requireKey = false } = {}) { return this.#read({ requireKey }).redact; }
  list() {
    const { entries, audit } = this.#read();
    return { entries: entries.map(publicEntry), audit: audit.map(safeAudit).reverse() };
  }
  #commit(snapshot, entries, metadata, operation, botId) {
    requireThat(entries.length <= MAX_ENTRIES && entries.reduce((total, entry) => total + Buffer.byteLength(entry.value), 0) <= MAX_BYTES,
      '保险箱已达容量上限。', 409);
    const key = readKey(this.keyFile);
    try {
      // Refuse a replacement while the key/snapshot changed; never re-encrypt old data under an unexpected key.
      if (snapshot.keySig !== signature(this.keyFile) || snapshot.dataSig !== signature(this.file)) throw badData();
      const audit = [...snapshot.audit, { time: new Date().toISOString(), operation, name: metadata.name, ...(botId ? { botId } : {}) }].slice(-AUDIT_LIMIT);
      const sealed = entries.map(({ value, sealed, wrappedKey, ...entry }) => sealed
        ? { ...entry, sealed, wrappedKey }
        : encryptedEntry(key, { ...entry, fingerprint: hexMac(key, 'fingerprint/v1', value).slice(0, 8) }, value));
      const data = { entries: sealed, audit };
      writePrivate(this.directory, this.file, JSON.stringify({ schema: SCHEMA, keyCheck: hexMac(key, SCHEMA),
        integrity: hexMac(key, 'vault-snapshot/v1', snapshotBody(data)), ...data }) + '\n');
      this.#cache = undefined;
      return sealed.find(entry => entry.id === metadata.id);
    } catch (error) { if (error instanceof VaultError) throw error; throw new VaultError(503, '凭证保险箱写入失败。'); }
    finally { key.fill(0); }
  }
  #metadataIsPublic(snapshot, value, metadata) {
    const own = compileCredentialRedactor([{ value, name: 'value' }]);
    const fieldsOf = row => [row.name, row.purpose, row.type, row.botId, ...(Array.isArray(row.allowedBots) ? row.allowedBots : [])];
    const publicFields = fieldsOf(metadata);
    const existingFields = [...snapshot.entries, ...snapshot.audit].flatMap(fieldsOf);
    requireThat(publicFields.every(field => snapshot.redact(field) === field) &&
      [...publicFields, ...existingFields].every(field => own(field) === field), '名称、类型、用途和 Bot ID 不能包含已知凭证值。');
  }
  create(input) {
    const snapshot = this.#read();
    requireThat(typeof input?.name === 'string' && NAME.test(input.name), '凭证名称无效。');
    requireThat(!snapshot.entries.some(entry => entry.name === input.name), '凭证名称已存在。', 409);
    checkValue(input.value);
    const now = new Date().toISOString();
    const entry = { id: randomUUID(), name: input.name, ...details(input), allowedBots: bots(input.allowedBots ?? []),
      createdAt: now, updatedAt: now, card: false, value: input.value };
    this.#metadataIsPublic(snapshot, input.value, entry);
    return publicEntry(this.#commit(snapshot, [...snapshot.entries, entry], entry, 'create'));
  }
  update(id, input) {
    const snapshot = this.#read();
    const current = snapshot.entries.find(entry => entry.id === id);
    requireThat(current, '凭证不存在。', 404);
    requireThat(input && (Object.hasOwn(input, 'value') || Object.hasOwn(input, 'allowedBots')), '必须提供新值或 Bot 列表。');
    const { sealed, wrappedKey, ...entry } = current;
    if (Object.hasOwn(input, 'value')) { checkValue(input.value); entry.value = input.value; }
    if (Object.hasOwn(input, 'allowedBots')) entry.allowedBots = bots(input.allowedBots);
    this.#metadataIsPublic(snapshot, entry.value, entry);
    entry.updatedAt = new Date().toISOString();
    return publicEntry(this.#commit(snapshot, snapshot.entries.map(item => item.id === id ? entry : item), entry,
      Object.hasOwn(input, 'value') ? 'rotate' : 'permissions'));
  }
  remove(id) {
    const snapshot = this.#read();
    const entry = snapshot.entries.find(item => item.id === id);
    requireThat(entry, '凭证不存在。', 404);
    this.#commit(snapshot, snapshot.entries.filter(item => item.id !== id), entry, 'delete');
  }
  saveCard({ botId, name, value } = {}) {
    const snapshot = this.#read();
    requireThat(typeof name === 'string' && ENV_NAME.test(name), '凭证卡片名称无效。');
    requireThat(typeof botId === 'string' && BOT.test(botId), '凭证卡片 Bot 无效。');
    checkValue(value);
    const current = snapshot.entries.find(entry => entry.name === name);
    // Granting read/use access never grants permission to rotate another Bot's or an admin's entry.
    requireThat(!current || (current.card === botId && allowed(current, botId)), '该名称由管理员或其他 Bot 管理。', 409);
    const now = new Date().toISOString();
    const entry = { id: current?.id ?? randomUUID(), name, type: 'env-legacy', purpose: '',
      allowedBots: current?.allowedBots ?? [botId], createdAt: current?.createdAt ?? now, updatedAt: now, card: botId, value };
    this.#metadataIsPublic(snapshot, value, entry);
    return publicEntry(this.#commit(snapshot, [...snapshot.entries.filter(item => item !== current), entry], entry,
      current ? 'card-rotate' : 'card-create', botId));
  }
  // Box-only transition: the original applier persists a reference, not a value. Resolve only a
  // matching card/entry at the final apply (never over HTTP and never for admin-created entries).
  resolveBoxEnvironment(secrets, enabled = boxTransitionEnabled(), canInjectForBot = () => true) {
    const result = Object.fromEntries(Object.entries(secrets).filter(([, value]) => !isBoxReference(value)));
    if (!enabled || Object.keys(result).length === Object.keys(secrets).length) return result;
    let entries;
    try { ({ entries } = this.#read()); } catch { return result; } // apply replace:true to remove stale P1 env
    const byName = new Map(entries.filter(entry => entry.card && allowed(entry, entry.card) && canInjectForBot(entry.card))
      .map(entry => [entry.name, entry]));
    for (const [name, ref] of Object.entries(secrets)) {
      const entry = byName.get(name);
      if (entry && ref === boxReference(entry.id)) Object.defineProperty(result, name, { value: entry.value, enumerable: true });
    }
    return result;
  }
}

export const boxTransitionEnabled = (env = process.env) => !/^(0|false|off|no)$/i.test(env.ROKBOT_VAULT_BOX_ENV?.trim() ?? '1');
export const boxReference = id => `${REF_PREFIX}${id}`;
export const isBoxReference = value => typeof value === 'string' && value.startsWith(REF_PREFIX);
let runtime;
export function runtimeVault(dataDir = process.env.ROKBOT_DATA_DIR ?? process.env.GROKBOT_DATA_DIR) {
  if (!dataDir) return null;
  const keyFile = process.env.ROKBOT_VAULT_KEY_FILE || KEY_PATH;
  const formats = process.env.ROKBOT_VAULT_DETECT ?? 'github,openai,aws';
  if (runtime?.dataDir !== dataDir || runtime.keyFile !== keyFile || runtime.formats !== formats) {
    runtime = { dataDir, keyFile, formats, vault: new Vault(dataDir, { keyFile, formats }) };
  }
  return runtime.vault;
}
export const runtimeRedactor = () => runtimeVault()?.redactor() ?? (value => value);
export function redactPayload(value, options) { return redactFields(value, runtimeRedactor(), options); }
