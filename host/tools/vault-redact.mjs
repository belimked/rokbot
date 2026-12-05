#!/usr/bin/env node
// Trusted offline redaction boundary for exporters. Never mount the key in the exporter itself.
import { runtimeVault } from '../server/vault.mjs';

try {
  const vault = runtimeVault();
  if (!vault) throw new Error();
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > 32 * 1024 * 1024) throw new Error();
    chunks.push(chunk);
  }
  // Even an uninitialized/missing-key instance must not silently write an unredacted export.
  const redact = vault.redactor({ requireKey: true });
  const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  process.stdout.write(redact(text));
} catch {
  console.error('Vault redaction failed: verify the instance key, vault data and UTF-8 input (up to 32 MiB).');
  process.exitCode = 1;
}
