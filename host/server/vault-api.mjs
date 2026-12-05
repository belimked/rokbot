import { check, jsonBody, sendJson } from './security.mjs';
import { redactFields } from '../runtime/vault-redaction.mjs';

const ROOT = '/admin/api/vault';
export async function vaultAdmin(request, response, path, vault) {
  const method = request.method;
  if (path === ROOT && method === 'GET') return sendJson(response, 200, vault.list());
  if (path === ROOT && method === 'POST') return sendJson(response, 201, vault.create(await jsonBody(request, 32 * 1024)));
  const id = /^\/admin\/api\/vault\/([a-f0-9-]{36})$/.exec(path)?.[1];
  if (id && method === 'PATCH') return sendJson(response, 200, vault.update(id, await jsonBody(request, 32 * 1024)));
  if (id && method === 'DELETE') { vault.remove(id); return sendJson(response, 200, { ok: true }); }
  check(false, 404, '凭证保险箱接口不存在。');
}

// Only mutate conversational fields, not identifiers, attachment paths or the secret-card submit.
const fieldsByMethod = new Map([
  ['/api/sendPrompt', ['prompt', 'richText', 'replyContext', 'replyQuote', 'quotedText', 'replyToText']],
  ['/api/respondToWidget', ['value']],
  ['/api/submitUserForm', ['values']],
]);
export function redactVaultMessage(input, path, vault, raw) {
  const fields = fieldsByMethod.get(path);
  if (!fields || !input || typeof input !== 'object' || Array.isArray(input)) return raw;
  const redact = vault.redactor();
  const copy = { ...input };
  for (const field of fields) {
    if (Object.hasOwn(copy, field)) copy[field] = redactFields(copy[field], redact, { detect: true });
  }
  return Buffer.from(JSON.stringify(copy));
}
