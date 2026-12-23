// parse-bgg.mjs
// Turns BGG's XML into the game objects baked into data/games.json. Kept apart
// from fetch-bgg.mjs, which starts fetching as soon as it loads, so the tests
// can import this without touching the network.

import { XMLParser } from 'fast-xml-parser';

export const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  // BGG writes apostrophes as &#039;, which the parser leaves alone by default.
  htmlEntities: true,
  // NB: isArray is consulted for ATTRIBUTES as well as elements. Without the
  // !isAttribute guard, the name="..." attribute on <rank> and <poll> gets
  // wrapped in an array, so `r.name === 'boardgame'` and
  // `p.name === 'suggested_numplayers'` silently never match, which zeroed
  // every rank and dropped every player poll from the bake.
  isArray: (name, _jpath, _isLeafNode, isAttribute) =>
    !isAttribute && ['item', 'link', 'name', 'rank', 'poll', 'results', 'result'].includes(name),
});

export const toArr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
export const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

// Parse the "suggested_numplayers" community poll into best/recommended counts.
//   • Recommended at N  ⇔  Best + Recommended votes > Not-Recommended votes
//   • Best at N         ⇔  Best votes lead the other two
// (Best ⊆ Recommended by construction.) "N+" overflow entries are skipped:
// they mean "more than the box max", which our exact-N filter doesn't use.
function parsePlayerPoll(it) {
  const poll = toArr(it.poll).find((p) => p.name === 'suggested_numplayers');
  const best = [];
  const rec = [];
  const votes = poll ? num(poll.totalvotes) : 0;
  if (poll) {
    for (const r of toArr(poll.results)) {
      const raw = String(r.numplayers ?? '');
      if (raw.includes('+')) continue;
      const n = parseInt(raw, 10);
      if (!Number.isFinite(n)) continue;
      const by = {};
      for (const res of toArr(r.result)) by[res.value] = num(res.numvotes);
      const b = by['Best'] || 0;
      const rc = by['Recommended'] || 0;
      const nr = by['Not Recommended'] || 0;
      if (b + rc + nr === 0) continue;
      if (b + rc > nr) rec.push(n);
      if (b > rc && b > nr) best.push(n);
    }
  }
  return { bestPlayers: best, recPlayers: rec, pollVotes: votes };
}

export function parseThing(it) {
  const names = toArr(it.name);
  const primary = names.find((n) => n.type === 'primary') || names[0] || {};
  const links = toArr(it.link);
  const cats = links.filter((l) => l.type === 'boardgamecategory').map((l) => l.value);
  const mechs = links.filter((l) => l.type === 'boardgamemechanic').map((l) => l.value);
  const ratings = it.statistics?.ratings || {};
  const ranks = toArr(ratings.ranks?.rank);
  const overall = ranks.find((r) => r.name === 'boardgame');
  const poll = parsePlayerPoll(it);
  return {
    id: num(it.id),
    name: primary.value || 'Unknown',
    year: num(it.yearpublished?.value),
    thumbnail: it.thumbnail || '',
    image: it.image || '',
    minPlayers: num(it.minplayers?.value),
    maxPlayers: num(it.maxplayers?.value),
    minTime: num(it.minplaytime?.value),
    maxTime: num(it.maxplaytime?.value),
    playTime: num(it.playingtime?.value),
    minAge: num(it.minage?.value),
    weight: Math.round(num(ratings.averageweight?.value) * 10) / 10,
    rating: Math.round(num(ratings.average?.value) * 10) / 10,
    rank: overall && overall.value !== 'Not Ranked' ? num(overall.value) : 0,
    cooperative: mechs.some((m) => /cooperative/i.test(m)),
    categories: cats,
    mechanics: mechs,
    bestPlayers: poll.bestPlayers,
    recPlayers: poll.recPlayers,
    pollVotes: poll.pollVotes,
  };
}
