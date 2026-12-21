import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  HELP_TICKET_TTL_SECONDS, helpCenterConfig, helpCenterUnread, helpTicketSignature, helpWindowUrl, searchHelpCenter, signHelpTicket,
} from '../server/help-center.mjs';

// The help center's own fixed vector (computed independently with openssl).
const VECTOR = {
  secret: 'rokbot-help-test-secret-0123456789abcdefghij',
  payloadJson: '{"v":1,"h":"vm-61","u":"u-1001","n":"小明","r":"member","iat":1767225600,"exp":1767226200}',
  ticket: 'eyJ2IjoxLCJoIjoidm0tNjEiLCJ1IjoidS0xMDAxIiwibiI6IuWwj-aYjiIsInIiOiJtZW1iZXIiLCJpYXQiOjE3NjcyMjU2MDAsImV4cCI6MTc2NzIyNjIwMH0.z9WtUx1ItmfBUgNlM74qTM9LDWlrbKnbLZYtnh3VRTA',
};
const CONFIG = { apiUrl: 'http://help.internal.example:9296', publicUrl: 'https://help.example.com', hostId: 'vm-61', secret: VECTOR.secret, enabled: true };

test('the help center settings: all four are passed through every compose file, empty by default', async () => {
  for (const file of ['compose.yaml', 'compose.host.yaml', 'docker-compose.images.yml']) {
    const text = await readFile(new URL(`../release/${file}`, import.meta.url), 'utf8');
    for (const name of ['ROKBOT_HELP_API_URL', 'ROKBOT_HELP_PUBLIC_URL', 'ROKBOT_HELP_HOST_ID', 'ROKBOT_HELP_SECRET'])
      assert.ok(text.includes(`      ${name}: \${${name}:-}\n`), `${file}: ${name}`);
  }
  assert.equal(helpCenterConfig({}).enabled, false);
  assert.equal(helpCenterConfig({ ROKBOT_HELP_API_URL: 'http://a', ROKBOT_HELP_HOST_ID: 'h' }).enabled, false);
  assert.equal(helpCenterConfig({ ROKBOT_HELP_API_URL: ' http://a ', ROKBOT_HELP_HOST_ID: 'h', ROKBOT_HELP_SECRET: 's' }).enabled, true);
  assert.equal(helpCenterConfig({ ROKBOT_HELP_API_URL: 'http://a', ROKBOT_HELP_HOST_ID: 'h', ROKBOT_HELP_SECRET: '  ' }).enabled, false);
});

test('ticket: the agreed fixed vector', () => {
  const ticket = signHelpTicket(VECTOR.secret, { hostId: 'vm-61', userId: 'u-1001', name: '小明', role: 'member', iat: 1767225600 });
  assert.equal(ticket, VECTOR.ticket);
  const [payload, sig] = ticket.split('.');
  assert.equal(Buffer.from(payload, 'base64url').toString('utf8'), VECTOR.payloadJson);
  assert.equal(helpTicketSignature(VECTOR.secret, payload), sig);
  assert.equal(HELP_TICKET_TTL_SECONDS, 600);
  // Any role other than admin is a member.
  const admin = JSON.parse(Buffer.from(signHelpTicket('s', { hostId: 'h', userId: 'u', role: 'admin', iat: 1 }).split('.')[0], 'base64url'));
  assert.deepEqual(admin, { v: 1, h: 'h', u: 'u', n: '', r: 'admin', iat: 1, exp: 601 });
  const other = JSON.parse(Buffer.from(signHelpTicket('s', { hostId: 'h', userId: 'u', role: 'owner', iat: 1 }).split('.')[0], 'base64url'));
  assert.equal(other.r, 'member');
});

test('the feedback window address carries a fresh ticket; none without the public address', () => {
  const url = new URL(helpWindowUrl(CONFIG, { userId: 'u-1001', name: '小明', role: 'member' }, 1767225600_000));
  assert.equal(url.origin + url.pathname, 'https://help.example.com/w/');
  assert.equal(url.searchParams.get('t'), VECTOR.ticket);
  assert.equal(new URL(helpWindowUrl({ ...CONFIG, publicUrl: 'https://help.example.com/' }, { userId: 'u' })).pathname, '/w/');
  assert.equal(helpWindowUrl({ ...CONFIG, publicUrl: '' }, { userId: 'u' }), null);
  assert.equal(helpWindowUrl({ ...CONFIG, enabled: false }, { userId: 'u' }), null);
});

test('search: POST /api/kb/search with the Bearer secret, a clean reply, and an error for every failure', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([String(url), init.method, init.headers.authorization, JSON.parse(init.body)]);
    return new Response(JSON.stringify({ items: [{ title: ' 怎么招学徒 ', text: '点 ＋', source: 'kb/hire.md', score: 0.7, extra: 1 }, null, { title: '', text: '' }] }), { status: 200 });
  };
  const items = await searchHelpCenter(CONFIG, { query: ' 招学徒 ', limit: 20, userId: 'bob' }, { fetchImpl });
  assert.deepEqual(items, [{ title: '怎么招学徒', text: '点 ＋', source: 'kb/hire.md', score: 0.7 }]);
  assert.deepEqual(calls, [['http://help.internal.example:9296/api/kb/search', 'POST', `Bearer ${VECTOR.secret}`, { query: '招学徒', limit: 8, userId: 'bob' }]]);
  await searchHelpCenter(CONFIG, { query: 'x' }, { fetchImpl });
  assert.equal(calls.at(-1)[3].limit, 5);
  for (const failing of [
    async () => new Response('{}', { status: 401 }),
    async () => new Response('{}', { status: 502 }),
    async () => new Response('not json', { status: 200 }),
    async () => new Response('{"items":"no"}', { status: 200 }),
    async () => { throw new TypeError('fetch failed'); },
  ]) await assert.rejects(searchHelpCenter(CONFIG, { query: 'x' }, { fetchImpl: failing }), { status: 502 });
  await assert.rejects(searchHelpCenter({ enabled: false }, { query: 'x' }), { status: 404 });
  await assert.rejects(searchHelpCenter(CONFIG, { query: '  ' }, { fetchImpl }), { status: 400 });
});

test('unread: GET /api/host/unread?user= with the Bearer secret; 0 when the center cannot answer', async () => {
  let seen;
  const unread = await helpCenterUnread(CONFIG, 'u-1001', { fetchImpl: async (url, init) => { seen = [String(url), init.headers.authorization]; return new Response('{"unread":3}'); } });
  assert.equal(unread, 3);
  assert.deepEqual(seen, ['http://help.internal.example:9296/api/host/unread?user=u-1001', `Bearer ${VECTOR.secret}`]);
  assert.equal(await helpCenterUnread(CONFIG, 'u', { fetchImpl: async () => new Response('{}', { status: 401 }) }), 0);
  assert.equal(await helpCenterUnread(CONFIG, 'u', { fetchImpl: async () => { throw new Error('down'); } }), 0);
  assert.equal(await helpCenterUnread(CONFIG, 'u', { fetchImpl: async () => new Response('{"unread":-2}') }), 0);
  await assert.rejects(helpCenterUnread({ enabled: false }, 'u'), { status: 404 });
});
