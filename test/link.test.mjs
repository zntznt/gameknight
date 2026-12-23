// Answers in the URL: what goes out must come back, and a link that was edited
// or has gone stale must never put the board in a state no click could reach.

import test from 'node:test';
import assert from 'node:assert/strict';
import { toHash, fromHash, RESERVED } from '../js/link.js';
import { NO_LIMITS } from '../js/ranking.js';
import { QUESTIONS } from '../js/questions.js';

const SHELVES = ['a', 'b', 'c'];
const fresh = { selected: SHELVES, answers: {}, constraints: { ...NO_LIMITS }, sortBy: 'rating' };

test('an untouched board has an empty hash, and an empty hash is an untouched board', () => {
  assert.equal(toHash(fresh, SHELVES), '');
  assert.deepEqual(fromHash('', SHELVES), fresh);
});

test('every answer survives the round trip', () => {
  const full = {
    selected: ['a', 'c'],
    answers: { sides: ['coop'], theme: ['fantasy', 'scifi'] },
    constraints: { players: 4, playerFit: 'best', wKey: 'med', maxTime: 90, minAge: 10 },
    sortBy: 'plays',
  };
  assert.deepEqual(fromHash(`#${toHash(full, SHELVES)}`, SHELVES), full);
});

test('every single option of every question survives the round trip', () => {
  for (const q of QUESTIONS) {
    for (const o of q.options) {
      const state = { ...fresh, answers: { [q.id]: [o.id] } };
      assert.deepEqual(fromHash(toHash(state, SHELVES), SHELVES), state, `${q.id}/${o.id}`);
    }
  }
});

test('no shelves is kept, but shelves that no longer exist fall back to all', () => {
  const none = { ...fresh, selected: [] };
  assert.deepEqual(fromHash(toHash(none, SHELVES), SHELVES), none);
  assert.deepEqual(fromHash('shelves=gone', SHELVES).selected, SHELVES);
  assert.deepEqual(fromHash('shelves=gone,b', SHELVES).selected, ['b']);
});

test('anything unrecognised is ignored', () => {
  const junk = 'players=99&fit=x&weight=-1&time=7&age=abc&sort=__proto__&sides=nope&__proto__=1&theme=,,&junk';
  assert.deepEqual(fromHash(junk, SHELVES), fresh);
  assert.deepEqual(fromHash('%E0%A4%A&&==', SHELVES), fresh);
});

test('a single choice question takes only one answer', () => {
  assert.equal(fromHash('sides=coop,teams', SHELVES).answers.sides.length, 1);
});

test('no question id collides with a limit in the URL', () => {
  assert.deepEqual(QUESTIONS.map((q) => q.id).filter((id) => RESERVED.includes(id)), []);
});
