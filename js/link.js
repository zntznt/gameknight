// link.js. The board's answers, written to and read from the URL's hash, so they
// survive a reload and can be sent to somebody.
//
// The hash rather than a query string: browsers never send it to the server, and
// the service worker's cache does not end up with a copy of the page per answer.
//
// Only what differs from a fresh board is written, so an untouched board keeps a
// clean URL. A link can be edited by hand, or outlive the option it names, so
// reading one keeps what it recognises and ignores the rest.

import { QUESTIONS, WEIGHT_BUCKETS } from './questions.js';
import { NO_LIMITS, PLAYER_COUNTS, PLAYER_FITS, TIME_CAPS, AGE_LIMITS, SORTS } from './ranking.js';

// URL name -> constraint, and the values it may take.
const LIMITS = {
  players: ['players', PLAYER_COUNTS],
  fit: ['playerFit', PLAYER_FITS],
  weight: ['wKey', WEIGHT_BUCKETS.map((b) => b.key)],
  time: ['maxTime', TIME_CAPS],
  age: ['minAge', AGE_LIMITS],
};
export const RESERVED = ['shelves', ...Object.keys(LIMITS), 'sort'];

export function toHash({ selected, answers, constraints, sortBy }, shelfIds) {
  const out = new URLSearchParams();
  if (selected.length !== shelfIds.length) out.set('shelves', selected.join(','));
  for (const q of QUESTIONS) {
    if ((answers[q.id] || []).length) out.set(q.id, answers[q.id].join(','));
  }
  for (const [name, [key]] of Object.entries(LIMITS)) {
    if (constraints[key] !== NO_LIMITS[key]) out.set(name, constraints[key]);
  }
  if (sortBy !== SORTS[0]) out.set('sort', sortBy);
  return out.toString().replaceAll('%2C', ','); // a comma is legal here, and readable
}

export function fromHash(hash, shelfIds) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const list = (name) => (params.get(name) || '').split(',').filter(Boolean);
  const oneOf = (name, allowed, fallback) => allowed.find((v) => String(v) === params.get(name)) ?? fallback;

  // An empty list really does mean no shelves. A list naming only shelves that
  // are gone does not, so that falls back to all of them.
  const named = list('shelves');
  const known = shelfIds.filter((id) => named.includes(id));
  const none = params.has('shelves') && !named.length;

  const answers = {};
  for (const q of QUESTIONS) {
    const asked = list(q.id);
    const ids = q.options.map((o) => o.id).filter((id) => asked.includes(id));
    if (ids.length) answers[q.id] = q.type === 'single' ? ids.slice(0, 1) : ids;
  }

  const constraints = { ...NO_LIMITS };
  for (const [name, [key, allowed]] of Object.entries(LIMITS)) {
    constraints[key] = oneOf(name, allowed, NO_LIMITS[key]);
  }

  return {
    selected: known.length || none ? known : [...shelfIds],
    answers,
    constraints,
    sortBy: oneOf('sort', SORTS, SORTS[0]),
  };
}
