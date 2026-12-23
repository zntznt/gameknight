// The BGG parser, tested with XML like the API's `thing` response. A mistake
// here would not crash the weekly fetch, it would commit wrong data.

import test from 'node:test';
import assert from 'node:assert/strict';
import { parser, toArr, parseThing } from '../scripts/parse-bgg.mjs';

const parse = (inner) =>
  toArr(parser.parse(`<items><item type="boardgame" id="42">${inner}</item></items>`).items.item).map(parseThing)[0];

const votes = (n, best, rec, not) => `<results numplayers="${n}">
  <result value="Best" numvotes="${best}"/>
  <result value="Recommended" numvotes="${rec}"/>
  <result value="Not Recommended" numvotes="${not}"/>
</results>`;
const poll = (...rows) => parse(`
  <poll name="suggested_playerage" totalvotes="7"><results><result value="8" numvotes="7"/></results></poll>
  <poll name="suggested_numplayers" totalvotes="50">${rows.join('')}</poll>`);

const ranks = (inner) => parse(`<statistics><ratings><ranks>${inner}</ranks></ratings></statistics>`).rank;

test('a full game parses into the shape games.json holds', () => {
  const game = parse(`
    <thumbnail>https://example.com/t.jpg</thumbnail>
    <image>https://example.com/i.jpg</image>
    <name type="alternate" value="Le Jeu"/>
    <name type="primary" value="Rock &amp; Roll"/>
    <yearpublished value="2019"/>
    <minplayers value="1"/><maxplayers value="4"/>
    <poll name="suggested_numplayers" totalvotes="30">${votes(2, 20, 5, 5)}</poll>
    <playingtime value="90"/><minplaytime value="60"/><maxplaytime value="90"/>
    <minage value="12"/>
    <link type="boardgamecategory" id="1" value="Fantasy"/>
    <link type="boardgamemechanic" id="2" value="Cooperative Game"/>
    <link type="boardgamedesigner" id="3" value="Somebody"/>
    <statistics><ratings>
      <average value="7.849"/><averageweight value="2.449"/>
      <ranks><rank type="subtype" name="boardgame" value="123"/></ranks>
    </ratings></statistics>`);
  assert.deepEqual(game, {
    id: 42,
    name: 'Rock & Roll',
    year: 2019,
    thumbnail: 'https://example.com/t.jpg',
    image: 'https://example.com/i.jpg',
    minPlayers: 1,
    maxPlayers: 4,
    minTime: 60,
    maxTime: 90,
    playTime: 90,
    minAge: 12,
    weight: 2.4,
    rating: 7.8,
    rank: 123,
    cooperative: true,
    categories: ['Fantasy'],
    mechanics: ['Cooperative Game'],
    bestPlayers: [2],
    recPlayers: [2],
    pollVotes: 30,
  });
});

test('a game BGG knows almost nothing about gets safe defaults', () => {
  const game = parse('<name type="primary" value="Bare"/>');
  assert.equal(game.name, 'Bare');
  for (const key of ['year', 'minPlayers', 'maxPlayers', 'playTime', 'minAge', 'weight', 'rating', 'rank', 'pollVotes']) {
    assert.equal(game[key], 0, key);
  }
  for (const key of ['categories', 'mechanics', 'bestPlayers', 'recPlayers']) assert.deepEqual(game[key], [], key);
  assert.equal(game.cooperative, false);
});

test('numeric entities are decoded, in names and in tags', () => {
  const game = parse(`<name type="primary" value="Hadrian&#039;s Wall"/>
    <link type="boardgamemechanic" id="1" value="Prisoner&#039;s Dilemma"/>`);
  assert.equal(game.name, "Hadrian's Wall");
  assert.deepEqual(game.mechanics, ["Prisoner's Dilemma"]);
});

test('rank is the overall one, not a family rank listed before it', () => {
  assert.equal(ranks('<rank name="strategygames" value="5"/><rank name="boardgame" value="99"/>'), 99);
});

test('an unranked game gets 0', () => {
  assert.equal(ranks('<rank name="boardgame" value="Not Ranked"/>'), 0);
});

test('best needs a strict lead, recommended needs a positive majority', () => {
  const game = poll(
    votes(1, 2, 3, 20), // mostly against
    votes(2, 5, 15, 4), // recommended
    votes(3, 20, 5, 1), // best
    votes(4, 10, 10, 2), // best ties recommended, so not best
    votes(5, 5, 5, 10) // for and against tie, so not recommended
  );
  assert.deepEqual(game.bestPlayers, [3]);
  assert.deepEqual(game.recPlayers, [2, 3, 4]);
  assert.equal(game.pollVotes, 50);
});

test('"N+" rows and rows without votes are skipped', () => {
  const game = poll(votes(3, 0, 0, 0), votes(4, 9, 1, 0), votes('4+', 9, 1, 0));
  assert.deepEqual(game.bestPlayers, [4]);
  assert.deepEqual(game.recPlayers, [4]);
});
