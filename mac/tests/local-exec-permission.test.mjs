// "Allow using the software installed on this computer" (docs/client-ux-v2.md section 14.2): the
// local-exec permission is off until the person turns it on in Settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { storedLocalPermission } from '../clients/desktop/local-exec.mjs';

test('nothing stored, unreadable or unknown: off', () => {
  for (const text of [undefined, null, '', '{', 'null', '[]', '{}', '{"permission":"maybe"}', '{"permission":true}']) {
    assert.equal(storedLocalPermission(text), 'never', String(text));
  }
});

test('a stored choice is kept', () => {
  for (const permission of ['ask', 'never', 'always']) assert.equal(storedLocalPermission(JSON.stringify({ permission })), permission);
});
