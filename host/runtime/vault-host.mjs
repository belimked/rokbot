import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatWithOptions } from 'node:util';
import { PRIMARY_USER_ID, readAgentUserPolicySync } from '../server/tenants.mjs';
import { boxTransitionEnabled, runtimeRedactor, runtimeVault, VaultError } from '../server/vault.mjs';

export const BOX_ENV_RESOLVER = Symbol.for('rokbot.vault.resolveBoxEnvironment');

export function installVaultConsole(dataDir, output = console) {
  const vault = runtimeVault(dataDir);
  for (const level of ['log', 'info', 'debug', 'warn', 'error', 'trace', 'dir', 'table']) {
    const write = output[['dir', 'table'].includes(level) ? 'log' : level]?.bind(output);
    if (!write) continue;
    output[level] = (...args) => {
      try { write('%s', vault.redactor()(formatWithOptions({ colors: false }, ...args))); }
      catch { write('[vault] Log omitted: credential redaction unavailable.'); }
    };
  }
}

// The old applier changes the entire default box environment. Never send a vault value
// to a third-party box or enable the global environment for a multi-user instance.
export function legacyVaultBoxPolicy({ dataDir, hostDataDir, boxRegistry }) {
  return botId => {
    try {
      const { users } = JSON.parse(readFileSync(join(dataDir, 'auth.json'), 'utf8'));
      if (!Array.isArray(users) || users.length !== 1 || users[0]?.id !== PRIMARY_USER_ID || users[0].disabled) return false;
      if (!readAgentUserPolicySync(hostDataDir, botId)?.isPrimary) return false;
      const defaultBox = boxRegistry.resolveConnectionForBot(null);
      const botBox = boxRegistry.resolveConnectionForBot(botId);
      return Boolean(defaultBox.entry?.builtin && !defaultBox.connection?.executionUrl &&
        botBox.mode === 'box' && botBox.connection?.boxId === defaultBox.connection?.boxId);
    } catch { return false; }
  };
}

export function installVaultHostBoundaries(dataDir, canInjectForBot) {
  const vault = runtimeVault(dataDir);
  globalThis[BOX_ENV_RESOLVER] = secrets => vault.resolveBoxEnvironment(secrets, boxTransitionEnabled(), canInjectForBot);
  installVaultConsole(dataDir);
}

export function protectHostLog(host) {
  if (typeof host.log !== 'function') return;
  const original = host.log;
  host.log = function (text, ...args) {
    let redacted;
    try { redacted = runtimeRedactor()(text); }
    catch { redacted = '[vault] Log omitted: credential redaction unavailable.'; }
    return original.call(this, redacted, ...args);
  };
}

export function vaultCardClient({ internalToken, recovered, canInjectForBot = () => false,
  port = process.env.ROKBOT_PORT ?? process.env.GROKBOT_PORT ?? 8000 }) {
  return {
    boxEnv: botId => recovered && boxTransitionEnabled() && canInjectForBot(botId),
    async save(input) {
      if (!internalToken) throw new VaultError(503, '凭证保险箱管理服务不可用。');
      const response = await fetch(`http://127.0.0.1:${port}/internal/vault/card`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { authorization: `Bearer ${internalToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if ([400, 409, 503].includes(response.status) && typeof result?.error === 'string') throw new VaultError(response.status, result.error);
      if (!response.ok || !/^[a-f0-9-]{36}$/.test(result?.id)) throw new VaultError(503, '凭证保险箱管理服务不可用。');
      return result.id;
    },
  };
}
