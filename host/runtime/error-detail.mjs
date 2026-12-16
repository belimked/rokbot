// Error text that an administrator may see or a person may copy: one line, no credentials.
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|xai|rk|pk|gsk|cr|ck)[-_][A-Za-z0-9_-]{8,}/g,
  /\bapikey_[A-Za-z0-9_]{16,}/g, /\bgh[pousr]_[A-Za-z0-9]{16,}/g, /\bgithub_pat_[A-Za-z0-9_]{16,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bAIza[0-9A-Za-z_-]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+){1,2}/g,
  /\b(?:bearer|basic)\s+[A-Za-z0-9._~+/-]{8,}=*/gi,
  /(?<=\/\/)[^\s/@]+@/g, // user:password@ in an address
  /(?<=(?:api[_-]?key|token|secret|password|authorization)["']?\s*[:=]\s*["']?)[^\s"',;&}]{6,}/gi,
  /\b[A-Za-z0-9_-]{40,}\b/g,
];

export function safeErrorText(value, { secrets = [], limit = 400 } = {}) {
  let text = String(value ?? '');
  for (const secret of secrets) if (typeof secret === 'string' && secret.length >= 6) text = text.split(secret).join('[redacted]');
  for (const pattern of SECRETS) text = text.replace(pattern, '[redacted]');
  text = text.replace(/[\s\u0000-\u001f\u007f`]+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}
