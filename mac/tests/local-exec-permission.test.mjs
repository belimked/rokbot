// "Allow using the software installed on this computer" (docs/client-ux-v2.md section 14.2): a new
// install starts off; a computer an older client already ran on keeps the old default 'ask'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { storedLocalPermission, initialLocalPermission } from '../clients/desktop/local-exec.mjs';

const nothing = [undefined, null, '', '{', 'null', '[]', '{}', '{"permission":"maybe"}', '{"permission":true}'];

test('nothing stored, unreadable or unknown: no stored choice', () => {
  for (const text of nothing) assert.equal(storedLocalPermission(text), null, String(text));
});

test('a new install starts off', () => {
  for (const text of nothing) assert.equal(initialLocalPermission(text), 'never', String(text));
  assert.equal(initialLocalPermission('', { installedBefore: false }), 'never');
});

test('a computer an older client ran on keeps asking', () => {
  for (const text of nothing) assert.equal(initialLocalPermission(text, { installedBefore: true }), 'ask', String(text));
});

test('a stored choice is kept either way', () => {
  for (const permission of ['ask', 'never', 'always']) {
    const text = JSON.stringify({ permission });
    assert.equal(storedLocalPermission(text), permission);
    assert.equal(initialLocalPermission(text), permission);
    assert.equal(initialLocalPermission(text, { installedBefore: true }), permission);
  }
});
