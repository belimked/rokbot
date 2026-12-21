import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PRIMARY_USER_ID } from '../server/tenants.mjs';
import { helpHost } from './help-host-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const skip = existsSync(join(HERE, '../server/node_modules/ws')) ? false : 'host/server/node_modules not installed';
const MINE = 'aaaaaaaa-1111-4111-8111-111111111111', BOBS = 'bbbbbbbb-2222-4222-8222-222222222222';

test('GET /local/apprentice-learning: the learning state of the caller\'s own Bots, for paired devices only', { skip }, async t => {
  let runtimeHasIt = true;
  const host = await helpHost(t, {
    helpEnv: {},
    coreReply: (method, body) => {
      if (method !== 'localApplicationRpc' || body.action !== 'rokbot.apprentice.list') return undefined;
      return runtimeHasIt ? { items: { [MINE]: { state: 'learning', startedAt: 5 }, [BOBS]: { state: 'done', startedAt: 7 }, '../x': { state: 'learning' } } } : {};
    },
  });
  const { server, admin, pair, device, origin } = host;
  server.apprentices.stop();
  const bob = await admin('POST', '/admin/api/users', { username: 'bob', password: 'bob-password-123', role: 'member' });
  await server.tenants.assignAgentOwner(BOBS, bob.json.user.id);
  const adminToken = await pair(PRIMARY_USER_ID), bobToken = await pair(bob.json.user.id);

  const mine = await device(adminToken, 'GET', '/local/apprentice-learning');
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.json, { items: { [MINE]: { state: 'learning', startedAt: 5 } } }, 'another account\'s Bot is left out');
  const bobs = await device(bobToken, 'GET', '/local/apprentice-learning');
  assert.deepEqual(bobs.json, { items: { [BOBS]: { state: 'done', startedAt: 7 } } });
  assert.equal(server.apprentices.isLearning(MINE), true, 'regular learning leaves it alone meanwhile');

  runtimeHasIt = false;
  assert.deepEqual((await device(adminToken, 'GET', '/local/apprentice-learning')).json, { items: {} });
  assert.equal((await fetch(`${origin}/local/apprentice-learning`)).status, 401);
});
