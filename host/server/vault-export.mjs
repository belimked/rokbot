import { chmod, lstat, mkdir, unlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname } from 'node:path';

// The exporter is trusted to read transcripts, not to read the key. Expose only a text filter,
// on a private Unix socket separately mounted into the exporter (never the Box or an HTTP port).
const MAX_BYTES = 32 * 1024 * 1024;

export async function startVaultExport(socketPath, vault) {
  const directory = dirname(socketPath);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const old = await lstat(socketPath).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (old) {
    if (!old.isSocket()) throw new Error('Vault export path is not a socket');
    await unlink(socketPath);
  }
  const sockets = new Set();
  const server = createServer({ allowHalfOpen: true }, socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setTimeout(10_000, () => socket.destroy());
    let length = 0;
    const chunks = [];
    socket.on('data', chunk => {
      length += chunk.length;
      if (length > MAX_BYTES) socket.destroy();
      else chunks.push(chunk);
    });
    socket.on('end', () => {
      try {
        const fields = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length)));
        if (!Array.isArray(fields) || fields.length > 16_384 || fields.some(value => typeof value !== 'string')) {
          return socket.end();
        }
        const redact = vault.redactor({ requireKey: true });
        const result = JSON.stringify(fields.map(value => redact(value, { detect: true })));
        socket.end(Buffer.byteLength(result) <= MAX_BYTES ? result : undefined);
      } catch {
        // No original text, key material, or vault diagnostics go to the exporter.
        socket.end();
      }
    });
  });
  server.maxConnections = 2;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });
  const close = () => new Promise(resolve => {
    for (const socket of sockets) socket.destroy();
    server.close(resolve);
  });
  try { await chmod(socketPath, 0o600); }
  catch (error) { await close(); throw error; }
  return close;
}
