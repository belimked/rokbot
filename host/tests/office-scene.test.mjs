// Seats and entrances of the office scene (host/server/client-features/office/scene.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { OFFICE_LIFT, officePlaces } from '../server/client-features/office/scene.js';

const bot = (id, status = 'idle', extra = {}) => ({ id, status, home: 'library', ...extra });
const spotOf = (bots, id) => officePlaces(bots).places.get(id);

test('a new Bot walks from the lift to the seat its status gives it', () => {
  for (const status of ['busy', 'wait', 'idle']) {
    const { room, spot } = spotOf([bot('a'), bot('new', status, { arriving: true })], 'new');
    assert.equal(room, 'office', status);
    assert.equal(spot.once, 1);
    assert.deepEqual(spot.path[0], [OFFICE_LIFT.x, OFFICE_LIFT.y]);
    assert.ok(spot.path.length <= 40 && spot.path.flat().every(Number.isFinite));
  }
  const desk = spotOf([bot('new', 'busy', { arriving: true })], 'new').spot;
  assert.equal(desk.pose, 'type');
  assert.equal(desk.path.at(-1)[0], desk.x, 'it ends behind its own chair');
});

test('newcomers do not stand on each other, and more than fit go to their own rooms', () => {
  const bots = Array.from({ length: 7 }, (_, index) => bot(`n${index}`, 'idle', { arriving: true }));
  const { places, hidden } = officePlaces(bots);
  assert.deepEqual(hidden, []);
  const spots = [...places.values()].map(({ room, spot }) => `${room}|${spot.x}|${spot.y}`);
  assert.equal(new Set(spots).size, 7);
});

test('a Bot that just finished stays at its desk; afterwards it goes to its room', () => {
  const working = spotOf([bot('a', 'busy')], 'a'), done = spotOf([bot('a', 'idle', { done: true })], 'a');
  assert.deepEqual([done.room, done.spot.x, done.spot.y, done.spot.pose], ['office', working.spot.x, working.spot.y, 'sit']);
  assert.equal(spotOf([bot('a')], 'a').room, 'library');
  assert.notEqual(spotOf([bot('a', 'wait', { done: true })], 'a').spot.pose, 'sit', 'waiting for the user comes first');
});
