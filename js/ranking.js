// ranking.js. Filters the games and puts them in order.
//
// Everything here is a pure function, kept apart from app.js so it can be
// tested without a browser. app.js has small wrappers that pass in its state.
//
//   constraintPreds   the limits. The only thing that removes games.
//   fitScore          how many answered wants a game matches.
//   weightFit/timeFit how far a game is from the complexity and length you
//                     chose, in steps. 0 is an exact match.
//   sortGames         by wants matched, then by those steps, then by the
//                     chosen score.

import { QUESTIONS, WEIGHT_BUCKETS } from './questions.js';
import { questionPredicate } from './data.js';

/* ---------------------------------------------------------------- time -- */
// The time limits on offer, ascending. Used by both the chips and timeFit.
export const TIME_CAPS = [15, 30, 45, 60, 90, 120, 180];

/* ------------------------------------------------------------- choices -- */
// What the other limits offer, and a board with none of them set. Shared by the
// chips and by link.js, so a link can only ask for what a chip could.
export const PLAYER_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8];
export const PLAYER_FITS = ['best', 'rec', 'supported'];
export const AGE_LIMITS = [6, 8, 10, 12, 14];
export const SORTS = ['rating', 'rank', 'plays']; // the first is the default
export const NO_LIMITS = { players: null, playerFit: 'rec', wKey: 'any', maxTime: null, minAge: null };

// A game's length, preferring the headline playing time.
export const timeOf = (g) => g.playTime || g.maxTime || g.minTime || 0;

/* -------------------------------------------------------------- weight -- */
export const bucketFor = (key) => WEIGHT_BUCKETS.find((b) => b.key === key) || WEIGHT_BUCKETS[0];

// Buckets excluding "Any", in ascending order, so a game's band is its index.
export const RATED_BUCKETS = WEIGHT_BUCKETS.filter((b) => b.key !== 'any');
const bandOf = (g) => RATED_BUCKETS.findIndex((b) => g.weight >= b.lo && g.weight < b.hi);

// A game with no weight passes the limit but sorts below every game that has
// one. This has to be more than the largest real distance.
export const UNRATED_WEIGHT_PENALTY = -RATED_BUCKETS.length;

// The same for a game with no length. The largest real distance is
// TIME_CAPS.length - 1.
export const UNKNOWN_TIME_PENALTY = -TIME_CAPS.length;

/* --------------------------------------------------------- player fit -- */
// 'supported' = the box min–max. 'rec'/'best' = BGG's suggested-players poll.
// A game with no poll votes falls back to the box range in all three modes.
// The "8" chip means "8 or more".
export function fitsPlayers(g, n, mode) {
  const atLeast = n >= 8;
  const inBox = atLeast ? g.maxPlayers >= 8 : g.minPlayers <= n && g.maxPlayers >= n;
  if (mode === 'supported') return inBox;
  const arr = mode === 'best' ? g.bestPlayers : g.recPlayers;
  if (!g.pollVotes || !Array.isArray(arr) || !arr.length) return inBox;
  return atLeast ? arr.some((c) => c >= 8) : arr.includes(n);
}

export function isBestAt(g, n) {
  if (!n || !g.pollVotes || !Array.isArray(g.bestPlayers)) return false;
  return n >= 8 ? g.bestPlayers.some((c) => c >= 8) : g.bestPlayers.includes(n);
}

export function isRecAt(g, n) {
  if (!n || !g.pollVotes || !Array.isArray(g.recPlayers)) return false;
  return n >= 8 ? g.recPlayers.some((c) => c >= 8) : g.recPlayers.includes(n);
}

// Only used to colour the tag in the shortlist. It does not affect the order.
export function fitTier(g, c) {
  if (!c.players || c.playerFit === 'supported') return 0;
  const best = isBestAt(g, c.players);
  const rec = isRecAt(g, c.players);
  if (c.playerFit === 'best') return best ? 3 : rec ? 2 : 1;
  return rec ? 3 : best ? 2 : 1;
}

/* ---------------------------------------------------------------- age -- */
// A game with no minimum age fails an age limit. This is the only limit where
// missing data removes a game.
//
// For weight and time, a wrong guess means a game that is longer or heavier
// than you wanted. Here it could mean a game that does not suit a child. When
// unknown ages were allowed, asking for 6+ on this shelf left seven games, all
// with no age, and the top one was a Netrunner fan expansion.
export const fitsAge = (g, minAge) => Boolean(g.minAge) && g.minAge <= minAge;

/* ------------------------------------------------------------- limits -- */
// Only this removes games. `skip` leaves out one limit, so its chips can show
// their own counts.
export function constraintPreds(c, skip = null) {
  const preds = [];
  const bk = bucketFor(c.wKey);
  if (c.players && skip !== 'players') preds.push((g) => fitsPlayers(g, c.players, c.playerFit));
  // A missing weight or length passes and is sorted lower instead. A missing
  // age does not pass; see above.
  //
  // Weight is a maximum, so lighter games stay. weightFit puts the ones closest
  // to your choice first.
  if (skip !== 'weight' && bk.hi < 99) {
    preds.push((g) => !g.weight || g.weight < bk.hi);
  }
  if (c.maxTime && skip !== 'time') {
    preds.push((g) => {
      const t = timeOf(g);
      return !t || t <= c.maxTime;
    });
  }
  if (c.minAge && skip !== 'age') preds.push((g) => fitsAge(g, c.minAge));
  return preds;
}

/* ----------------------------------------------------------- want fit -- */
// How many of the answered wants this game matches. Each question is worth one
// point, however many options are chosen in it.
export function fitScore(g, answers) {
  let score = 0;
  for (const q of QUESTIONS) {
    const pred = questionPredicate(q, answers[q.id]);
    if (pred && pred(g)) score += 1;
  }
  return score;
}

// How many wants are in play at all, so fit can be shown as "2 of 3".
export function answeredWants(answers) {
  return QUESTIONS.filter((q) => (answers[q.id] || []).length > 0).length;
}

// The best score anything in the pool reaches, and how many games reach it.
export function bestFit(games, answers) {
  const scores = games.map((g) => fitScore(g, answers));
  const score = Math.max(0, ...scores);
  return { score, count: scores.filter((s) => s === score).length };
}

// The same tally as fitScore, in words: the chosen options this game has, and
// the answered questions it misses. A question with several options ticked is
// satisfied by any of them, so only a question with none counts as missed.
export function fitReasons(g, answers) {
  const has = [];
  const misses = [];
  for (const q of QUESTIONS) {
    const chosen = q.options.filter((o) => (answers[q.id] || []).includes(o.id));
    const hits = chosen.filter((o) => o.match(g));
    if (hits.length) has.push(...hits.map((o) => o.label));
    else if (chosen.length) misses.push(chosen.map((o) => o.label).join(' or '));
  }
  return { has, misses };
}

/* ---------------------------------------------------------- limit fit -- */
// How far a game is from the complexity and length you chose, in steps. 0 is an
// exact match and each step costs one. Lighter and shorter games pass the
// limits, so this is what sorts them. Games with missing data go below every
// game that has it.

// -Math.abs(0) is -0. Return a plain 0 instead.
const notches = (d) => (d === 0 ? 0 : -Math.abs(d));

export function weightFit(g, key) {
  if (key === 'any') return 0; // no preference expressed
  const target = RATED_BUCKETS.findIndex((b) => b.key === key);
  if (target < 0) return 0;
  if (!g.weight) return UNRATED_WEIGHT_PENALTY;
  const band = bandOf(g);
  return band < 0 ? UNRATED_WEIGHT_PENALTY : notches(target - band);
}

// A game's step is the shortest time limit it fits. 50 and 60 minute games are
// both on the "60" step, and a 15 minute game is three steps below it.
export function timeFit(g, cap) {
  if (!cap) return 0;
  const target = TIME_CAPS.indexOf(cap);
  if (target < 0) return 0;
  const t = timeOf(g);
  if (!t) return UNKNOWN_TIME_PENALTY;
  const rung = TIME_CAPS.findIndex((c) => t <= c);
  return rung < 0 ? UNKNOWN_TIME_PENALTY : notches(target - rung);
}

// Added together, because both are in steps and neither matters more.
export const limitFit = (g, c) => weightFit(g, c.wKey) + timeFit(g, c.maxTime);

export function anyFilters(answers, c) {
  return (
    QUESTIONS.some((q) => (answers[q.id] || []).length > 0) ||
    !!c.players || !!c.maxTime || !!c.minAge || c.wKey !== 'any'
  );
}

/* ------------------------------------------------------------ sorting -- */
// Exported: the sort tag in app.js shows this number as well as sorting by it.
export const playsThisMonth = (g) => g.playsThisMonth || 0;

// By wants matched. The chosen score is used among games that match equally.
export function sortGames(games, { answers, constraints, sortBy }) {
  // Scored once per game here, because the comparison runs many times per game.
  const fits = new Map(games.map((g) => [g, fitScore(g, answers)]));
  const lims = new Map(games.map((g) => [g, limitFit(g, constraints)]));
  return games.slice().sort((a, b) => {
    const fit = fits.get(b) - fits.get(a);
    if (fit) return fit;
    // Then by how close the complexity and length are to what you chose, so a
    // medium two hour game comes before a short, light one.
    const lim = lims.get(b) - lims.get(a);
    if (lim) return lim;
    if (sortBy === 'plays') {
      const d = playsThisMonth(b) - playsThisMonth(a);
      if (d) return d;
    }
    if (sortBy === 'rank') {
      const ra = a.rank > 0 ? a.rank : Infinity;
      const rb = b.rank > 0 ? b.rank : Infinity;
      if (ra !== rb) return ra - rb; // unranked sinks to the bottom
    }
    const byRating = (b.rating || 0) - (a.rating || 0);
    if (byRating) return byRating;
    // Then by BGG rank. Ratings are rounded to one decimal, so most games tie
    // on rating. Without this, ties depend on the order games.json happens to
    // be in.
    const ra = a.rank > 0 ? a.rank : Infinity;
    const rb = b.rank > 0 ? b.rank : Infinity;
    if (ra !== rb) return ra - rb;
    // Then by id, because unranked games all tie on rank. This makes the order
    // fully independent of the file.
    return a.id - b.id;
  });
}
