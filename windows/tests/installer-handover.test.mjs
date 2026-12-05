import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAC_INSTALL_ERROR_FILENAME } from '../../mac/clients/desktop/mac-install.mjs';
import { INSTALL_RESULT_FILENAME, WINDOWS_SETUP_HANDOVER_MARKER } from '../../mac/clients/desktop/updater.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const goSource = readFileSync(path.join(root, 'installer/setuplog.go'), 'utf8');
const goConst = name => new RegExp(`\\b${name}\\s*=\\s*"([^"]+)"`).exec(goSource)?.[1];

test('installer and desktop client agree on the hand-over contract', () => {
  assert.equal(goConst('handoverMarker'), WINDOWS_SETUP_HANDOVER_MARKER);
  assert.equal(goConst('installResultName'), INSTALL_RESULT_FILENAME);
  // The 1.3.2/1.3.3 clients already read <profile>\updates\install-error.json on start.
  assert.equal(goConst('installErrorFilename'), MAC_INSTALL_ERROR_FILENAME);
  for (const option of ['"--wait-pid="', '"--result="', '"/D="']) assert.ok(goSource.includes(option), option);
});

test('the shipped stub was rebuilt from the installer source with the hand-over', () => {
  const stub = readFileSync(path.join(root, 'dist/installer/rokbot-setup-stub.exe'));
  assert.equal(stub.subarray(0, 2).toString('latin1'), 'MZ');
  for (const text of [WINDOWS_SETUP_HANDOVER_MARKER, 'installer-logs', '--wait-pid=', '--result=', 'rokbot-setup-result/v1']) {
    assert.ok(stub.includes(Buffer.from(text, 'latin1')), `stub lacks ${text}; rebuild windows/dist/installer/rokbot-setup-stub.exe`);
  }
});
