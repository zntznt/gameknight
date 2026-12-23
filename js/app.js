// app.js. The interface.
//
// A page of numbered sections (00 shelves, then the wants, then the limits) and
// a results view. A section with nothing selected has no effect.
//
// Every state change rebuilds each root. With a few hundred games that is fast
// enough. The strip's scroll position is kept.

import { loadData, poolFor, applyFilters } from './data.js';
import { QUESTIONS, WEIGHT_BUCKETS } from './questions.js';
import * as rank from './ranking.js';
import { toHash, fromHash } from './link.js';

/* ------------------------------------------------------------------ dom -- */
const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text; // textContent throughout: BGG strings are untrusted
  return n;
};
const frag = () => document.createDocumentFragment();

// The knight as inline SVG. The same path is in icons/knight.svg and
// index.html, so change all three together.
const KNIGHT_VIEWBOX = '523.862 373.852 1085.178 1304.128';
const KNIGHT_PATH = document.querySelector('.gk-mark svg path')?.getAttribute('d') || '';
function knightGlyph(cls) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', KNIGHT_VIEWBOX);
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('d', KNIGHT_PATH);
  svg.appendChild(path);
  return svg;
}

/* ---------------------------------------------------------------- state -- */
const state = {
  data: null,
  view: 'board', // 'board' | 'verdict'
  selected: [], // shelf ids
  answers: {}, // questionId -> [optionId]
  constraints: { ...rank.NO_LIMITS },
  sortBy: 'rating', // 'rating' | 'rank' | 'plays'
  pickId: null, // manual "Pick another" choice
  sheetGame: null,
  showAll: false, // the whole shortlist, or just the top of it
  failed: {}, // game ids whose thumbnail 404'd
};

// Section numbers: 00 is the shelves, then the wants, then the limits. Counted
// from QUESTIONS.length, so adding a want renumbers the limits.
const num2 = (n) => String(n).padStart(2, '0');
const LIMITS_START = QUESTIONS.length + 1;
const SECTIONS = ['players', 'fit', 'weight', 'time', 'age', 'sort'].reduce(
  (acc, key, i) => ({ ...acc, [key]: num2(LIMITS_START + i) }),
  {}
);

// How many of the top-ranked games "Pick another" chooses between.
const DEAL_WINDOW = 10;
// How many runners-up the verdict lists before "Show all".
const SHORTLIST = 10;

// The sorting rules are in ranking.js, so they can be tested without a browser.
// These wrappers pass them the current state.
const { TIME_CAPS, timeOf, fitsPlayers, isBestAt, playsThisMonth } = rank;

const constraintPreds = (c = state.constraints, skip = null) => rank.constraintPreds(c, skip);
const fitScore = (g) => rank.fitScore(g, state.answers);
const answeredWants = () => rank.answeredWants(state.answers);
const fitTier = (g) => rank.fitTier(g, state.constraints);
const anyFilters = () => rank.anyFilters(state.answers, state.constraints);
const sortGames = (games) => rank.sortGames(games, state);

function basePool() {
  return poolFor(state.data, state.selected);
}

// Only the limits remove games. Wants affect the order; see fitScore.
function remaining() {
  return applyFilters(basePool(), constraintPreds());
}

/* ----------------------------------------------------------- formatting -- */
// Compress [1,2,3,5] → "1–3, 5".
function formatCounts(arr) {
  const a = [...new Set(arr)].sort((x, y) => x - y);
  const runs = [];
  let start = null;
  let prev = null;
  for (const n of a) {
    if (start === null) start = prev = n;
    else if (n === prev + 1) prev = n;
    else {
      runs.push([start, prev]);
      start = prev = n;
    }
  }
  if (start !== null) runs.push([start, prev]);
  return runs.map(([lo, hi]) => (lo === hi ? `${lo}` : `${lo}–${hi}`)).join(', ');
}

function timeStr(g) {
  const lo = g.minTime;
  const hi = g.playTime || g.maxTime || g.minTime;
  if (!hi) return 'time unknown';
  return lo && hi && lo !== hi ? `${lo}–${hi} min` : `${hi} min`;
}

function metaLine(g) {
  const hi = g.maxPlayers >= 99 ? '∞' : g.maxPlayers;
  const players =
    g.minPlayers === g.maxPlayers
      ? g.maxPlayers === 1
        ? 'solo only'
        : `${g.maxPlayers} players only`
      : `${g.minPlayers}–${hi} players`;
  const weight = g.weight ? `weight ${g.weight.toFixed(1)}` : 'no weight rating';
  return [players, timeStr(g), weight].join('  ·  ');
}

// The headline number always matches the sort section's choice.
function sortTag(g, short) {
  const by = state.sortBy;
  if (by === 'rank') {
    if (!(g.rank > 0)) return short ? 'n/a' : 'unranked';
    return short ? `#${g.rank}` : `BGG #${g.rank}`;
  }
  if (by === 'plays') {
    const n = playsThisMonth(g);
    if (short) return `${n}×`;
    return n ? `${n} play${n === 1 ? '' : 's'} this month` : 'no plays this month';
  }
  if (!g.rating) return short ? 'n/a' : 'unrated';
  return short ? `★ ${g.rating.toFixed(1)}` : `★ ${g.rating.toFixed(1)} rating`;
}

// How many other games match exactly as many wants as this one. Not cached,
// because it changes with every limit.
function tiedAtFit(g, got) {
  return remaining().filter((x) => x.id !== g.id && fitScore(x) === got).length;
}

function tagsFor(g, isHero) {
  const n = state.constraints.players;
  const out = [{ text: sortTag(g), cls: 'gk-tag--sort' }];
  // Shows how many preferences the game matches, once there are any.
  const asked = answeredWants();
  if (asked > 0) {
    const got = fitScore(g);
    out.push({
      text: `matches ${got} of ${asked} preference${asked === 1 ? '' : 's'}`,
      cls: got === asked ? 'gk-tag--fit' : '',
    });
    // With one preference set, a median of 40 other games match just as well
    // and only the sort score separates them. So the main card says how many
    // games are tied.
    const alsoTied = isHero ? tiedAtFit(g, got) : 0;
    if (alsoTied > 0) out.push({ text: `tied with ${alsoTied} other${alsoTied === 1 ? '' : 's'}`, cls: 'gk-tag--muted' });
  }
  if (g.pollVotes && Array.isArray(g.bestPlayers) && g.bestPlayers.length) {
    out.push({
      text: `best at ${formatCounts(g.bestPlayers)}`,
      cls: isBestAt(g, n) ? 'gk-tag--fit' : '',
    });
  }
  if (g.cooperative) out.push({ text: 'co-op', cls: '' });
  (g.categories || []).slice(0, 2).forEach((c) => out.push({ text: c, cls: '' }));
  (g.mechanics || []).slice(0, 2).forEach((m) => out.push({ text: m, cls: '' }));
  return out;
}

// The detail behind "matches 2 of 3 preferences": which ones match and which
// don't.
function whyBlock(g) {
  const { has, misses } = rank.fitReasons(g, state.answers);
  const block = el('div', 'gk-why');
  if (has.length) block.appendChild(el('div', 'gk-why__has', `Matches: ${has.join(', ')}`));
  if (misses.length) block.appendChild(el('div', null, `Doesn’t match: ${misses.join(', ')}`));
  return block;
}

// Wants don't change the count in the header, so this shows that a choice did
// something: how many games match it. It does not name a game.
function fitNote() {
  const asked = answeredWants();
  const pool = remaining();
  if (!asked || !pool.length) return '';
  const { score, count } = rank.bestFit(pool, state.answers);
  if (!score) return asked === 1 ? 'No games match that' : 'No games match any of your preferences';
  const games = count === 1 ? '1 game matches' : `${count} games match`;
  if (score < asked) return `Closest: ${games} ${score} of ${asked} preferences`;
  if (asked === 1) return `${games} what you picked`;
  return asked === 2 ? `${games} both preferences` : `${games} all ${asked} preferences`;
}

function ownersLine(g) {
  const cols = (state.data && state.data.collections) || [];
  const names = (g.owners || []).map((id) => (cols.find((c) => c.id === id) || {}).label || id);
  return names.length ? `Owned by ${names.join(' & ')}` : '';
}

/* ---------------------------------------------------------------- tiles -- */
function initialsFor(g) {
  return (g.name || '?').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 2).toUpperCase() || '?';
}

// Remembers thumbnails that failed to load, so the monogram stays. A whole
// strip often fails at once, so the failures share one re-render.
let failTimer = null;
function markFailed(id) {
  if (state.failed[id]) return;
  state.failed[id] = true;
  clearTimeout(failTimer);
  failTimer = setTimeout(render, 60);
}

// size: 34 | 44 | 72 | 96
function tile(g, size, tag = 'span') {
  const wrap = el(tag, `gk-tile gk-tile--${size}`);
  const broken = !g.thumbnail || state.failed[g.id];
  if (broken) {
    wrap.appendChild(el('span', 'gk-tile__ini', initialsFor(g)));
    return wrap;
  }
  const img = el('img');
  img.src = g.thumbnail;
  img.alt = '';
  img.loading = 'lazy';
  img.onerror = () => markFailed(g.id);
  wrap.appendChild(img);
  return wrap;
}

function tagRow(g, isHero) {
  const row = el('div', 'gk-tags');
  tagsFor(g, isHero).forEach((t) => row.appendChild(el('span', `gk-tag ${t.cls}`.trim(), t.text)));
  return row;
}

/* --------------------------------------------------- guided scroll ------- */
// Scrolls on after the first pick in a section. Stops when the reader scrolls,
// and starts again after a pause, lining up the nearest section.
const guide = { armed: true, progScroll: false, scrollRef: 0, lastActivity: Date.now(), timer: null };

const headerH = () => {
  const h = $('.gk-header');
  return h ? h.offsetHeight : 82;
};
const sectionEls = () => [...document.querySelectorAll('main section[data-gk-section]')];

function scrollToSection(i, correct = true) {
  const node = sectionEls()[i];
  if (!node) return;
  const anchor = headerH() + 10;
  const top = Math.max(0, node.getBoundingClientRect().top + window.scrollY - anchor);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  guide.progScroll = true;
  window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
  clearTimeout(guide.timer);
  guide.timer = setTimeout(() => {
    // The target can move during the scroll if the page grows, so measure again
    // at the end and correct once.
    const now = sectionEls()[i];
    if (correct && now && Math.abs(now.getBoundingClientRect().top - anchor) > 24) {
      scrollToSection(i, false);
      return;
    }
    guide.progScroll = false;
    guide.scrollRef = window.scrollY;
    guide.lastActivity = Date.now();
  }, 900);
}

function advanceFrom(sectionId) {
  if (!guide.armed) return;
  setTimeout(() => {
    if (!guide.armed) return;
    const i = sectionEls().findIndex((n) => n.dataset.gkSection === String(sectionId));
    if (i >= 0) scrollToSection(i + 1);
  }, 220);
}

function nearestSection() {
  const anchor = headerH() + 12;
  let index = 0;
  let bestD = Infinity;
  let delta = 0;
  sectionEls().forEach((node, i) => {
    const top = node.getBoundingClientRect().top;
    const d = Math.abs(top - anchor);
    if (d < bestD) {
      bestD = d;
      index = i;
      delta = top - anchor;
    }
  });
  return { index, delta };
}

function checkIdle() {
  if (state.view !== 'board' || state.sheetGame || guide.progScroll) return;
  if (Date.now() - guide.lastActivity < 2600) return;
  const { index, delta } = nearestSection();
  guide.armed = true; // re-arm unconditionally
  guide.lastActivity = Date.now();
  if (Math.abs(delta) > 26) scrollToSection(index);
  else guide.scrollRef = window.scrollY;
}

/* --------------------------------------------------------------- render -- */
// Every click changes state through here. The exceptions are not clicks: boot()
// loads the data, and markFailed() records a broken image.
// Any change to a filter, a shelf, or the sort must also pass pickId: null, to
// drop the manual pick.
function setState(patch) {
  Object.assign(state, patch);
  render();
  syncUrl();
}
function setConstraint(patch) {
  setState({ constraints: { ...state.constraints, ...patch }, pickId: null });
}

/* ------------------------------------------------------ history & focus -- */
// The verdict and the quick look sheet each get a history entry, so the
// browser's Back (a swipe, on a phone) undoes them instead of leaving the site.
// The answers live in the URL (see link.js). The view, the open sheet and a dealt
// game live in the entry's state, so a reload keeps them but a shared link opens
// the board.
const shelfIds = () => (state.data.collections || []).map((c) => c.id);
const historyEntry = () => ({
  view: state.view,
  sheet: state.sheetGame ? state.sheetGame.id : null,
  pick: state.pickId,
});

function syncUrl() {
  const hash = toHash(state, shelfIds());
  const url = location.pathname + location.search + (hash && `#${hash}`);
  history.replaceState(historyEntry(), '', url);
}

const gameById = (id) => state.data.games.find((g) => g.id === id) || null;

let boardY = 0; // where the board was scrolled to when the verdict opened
let goingBack = false; // history.back() is async; a double press must not go two back

function openVerdict() {
  boardY = window.scrollY;
  history.pushState(null, ''); // setState fills the new entry in
  setState({ view: 'verdict', showAll: false });
  window.scrollTo({ top: 0 });
}

function openSheet(g) {
  history.pushState(null, '');
  setState({ sheetGame: g });
}

function goBack() {
  if (goingBack) return;
  goingBack = true;
  history.back();
}

function onPopState(e) {
  goingBack = false;
  // Every entry made by the app has state. One without it is a link opened in
  // this tab or a hash edited by hand, so read the answers from the hash.
  const { view, sheet } = e.state || { view: 'board', sheet: null };
  const moved = view !== state.view;
  const answers = e.state ? {} : { ...fromHash(location.hash, shelfIds()), pickId: null };
  setState({ ...answers, view, sheetGame: gameById(sheet) });
  if (moved) window.scrollTo({ top: view === 'board' ? boardY : 0 });
}

// Rendering replaces the DOM, which would lose keyboard focus. So note which
// control had it and focus its replacement. Its position within its root is
// enough to find it, because a click never reorders the controls around it. The
// class check covers a control that is gone.
const CONTROLS = 'button, a[href]';
let sheetOpener = null;

function focusSpot() {
  const node = document.activeElement;
  const root = node && node.closest('#gkLive, #gkRoot, #gkBarRoot, #gkSheetRoot');
  if (!root) return null;
  return { root, index: [...root.querySelectorAll(CONTROLS)].indexOf(node), cls: node.classList[0] };
}

function restoreFocus(spot) {
  if (!spot) return;
  const node = spot.root.querySelectorAll(CONTROLS)[spot.index];
  if (node && node.classList[0] === spot.cls) node.focus({ preventScroll: true });
  else focusHeading();
}

function focusHeading() {
  const h = $('main h1');
  if (!h) return;
  h.tabIndex = -1; // focusable from script, without becoming a tab stop
  h.focus({ preventScroll: true });
}

function sectionHead(num, title, answered) {
  const head = el('div', 'gk-sechead');
  head.appendChild(el('span', `gk-badge${answered ? ' gk-badge--on' : ''}`, num));
  head.appendChild(el('h2', 'gk-sectitle', title));
  return head;
}

function makeSection(num, title, answered, body) {
  const sec = el('section', 'gk-section');
  sec.dataset.gkSection = num;
  sec.appendChild(sectionHead(num, title, answered));
  sec.appendChild(body);
  return sec;
}

/* --- header live row ------------------------------------------------------ */
function renderLive() {
  const root = $('#gkLive');
  const prevScroll = root.querySelector('.gk-strip')?.scrollLeft || 0;
  if (!state.data) {
    root.replaceChildren();
    return;
  }
  const out = frag();

  const games = sortGames(remaining());
  const total = basePool().length;

  const live = el('div', 'gk-live');
  live.appendChild(el('span', `gk-live__n${games.length === 0 ? ' gk-live__n--zero' : ''}`, String(games.length)));
  live.appendChild(el('span', 'gk-live__total', `/ ${total}`));
  out.appendChild(live);

  if (anyFilters()) {
    const clear = el('button', 'gk-clear', 'clear');
    clear.type = 'button';
    clear.onclick = resetAll;
    out.appendChild(clear);
  }

  const strip = el('div', 'gk-strip');
  if (games.length === 0) {
    strip.appendChild(el('div', 'gk-strip__empty', state.selected.length
      ? 'No games fit those limits.'
      : 'Choose at least one collection.'));
  } else {
    games.forEach((g) => {
      const btn = tile(g, 34, 'button');
      btn.type = 'button';
      btn.title = g.name;
      btn.setAttribute('aria-label', `${g.name}, details`);
      btn.onclick = () => openSheet(g);
      strip.appendChild(btn);
    });
  }
  out.appendChild(strip);
  root.replaceChildren(out);
  strip.scrollLeft = prevScroll;
}

/* --- 00 shelves ----------------------------------------------------------- */
function renderShelves() {
  const grid = el('div', 'gk-shelves');
  state.data.collections.forEach((col) => {
    const on = state.selected.includes(col.id);
    const count = state.data.games.filter((g) => (g.owners || []).includes(col.id)).length;

    const wrap = el('div', 'gk-shelf');
    const btn = el('button', `gk-shelf__btn${on ? ' gk-shelf__btn--on' : ''}`);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    // The owner's BGG avatar, or a monogram if there is none or it fails to
    // load.
    const monogram = (col.label || col.bggUser || '?').trim().charAt(0).toUpperCase();
    const avatar = el('span', 'gk-shelf__avatar');
    if (col.avatar && !state.failed[`av:${col.id}`]) {
      const img = el('img');
      img.src = col.avatar;
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = () => markFailed(`av:${col.id}`);
      avatar.appendChild(img);
    } else {
      avatar.textContent = monogram;
    }
    btn.appendChild(avatar);
    const text = el('span', 'gk-shelf__text');
    text.appendChild(el('span', 'gk-shelf__label', col.label));
    text.appendChild(
      el('span', 'gk-shelf__sub', `${col.bggUser ? '@' + col.bggUser : ''} · ${count} games`)
    );
    btn.appendChild(text);
    btn.appendChild(el('span', 'gk-shelf__dot'));
    btn.onclick = () => {
      const selected = on
        ? state.selected.filter((x) => x !== col.id)
        : [...state.selected, col.id];
      setState({ selected, pickId: null });
    };
    wrap.appendChild(btn);

    const link = el('a', 'gk-shelf__link', '↗');
    link.href = col.bggUser ? `https://boardgamegeek.com/user/${col.bggUser}` : 'https://boardgamegeek.com';
    link.target = '_blank';
    link.rel = 'noopener';
    link.title = col.bggUser ? `${col.bggUser} on BoardGameGeek` : 'BoardGameGeek';
    wrap.appendChild(link);

    grid.appendChild(wrap);
  });
  return makeSection('00', 'Whose games are we choosing from?', state.selected.length > 0, grid);
}

/* --- the wants ------------------------------------------------------------ */
function renderWants() {
  const out = frag();
  const base = basePool();

  QUESTIONS.forEach((q, qi) => {
    const num = num2(qi + 1);
    const sel = new Set(state.answers[q.id] || []);
    // Counts how many of the games left by the limits match this option. Other
    // wants don't affect it.
    const context = applyFilters(base, constraintPreds());

    const grid = el('div', 'gk-options');
    // Use a number of columns that divides the options evenly, so the last row
    // is full: six options go 3+3 instead of 5+1. Two columns would be too few
    // for long lists, so 3 is the minimum. If nothing divides evenly, CSS uses
    // its default.
    const cols = [5, 4, 3].find((c) => q.options.length % c === 0);
    if (cols) grid.style.setProperty('--cols', String(cols));

    q.options.forEach((o) => {
      const on = sel.has(o.id);
      const count = context.filter(o.match).length;

      const btn = el('button', `gk-option${on ? ' gk-option--on' : ''}${count === 0 && !on ? ' gk-option--empty' : ''}`);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.appendChild(el('span', 'gk-option__label', o.label));
      btn.appendChild(
        el('span', `gk-option__count${count === 0 ? ' gk-option__count--zero' : ''}`, String(count))
      );
      btn.onclick = () => {
        const firstPick = (state.answers[q.id] || []).length === 0;
        const cur = new Set(state.answers[q.id] || []);
        let next;
        if (q.type === 'single') next = cur.has(o.id) ? [] : [o.id];
        else {
          if (cur.has(o.id)) cur.delete(o.id);
          else cur.add(o.id);
          next = [...cur];
        }
        setState({ answers: { ...state.answers, [q.id]: next }, pickId: null });
        if (firstPick) advanceFrom(num); // later picks must not move the page
      };
      grid.appendChild(btn);
    });

    out.appendChild(makeSection(num, q.title, sel.size > 0, grid));
  });
  return out;
}

/* --- the limits ----------------------------------------------------------- */
// `zeroSub` shows the sub-line in red, for a limit that would leave no games.
// The sort section's sub-line is a hint, not a count, so it never sets this.
function chip({ label, sub, on, empty, zeroSub, disabled = false, onClick }) {
  const btn = el('button', `gk-chip${on ? ' gk-chip--on' : ''}${empty ? ' gk-chip--empty' : ''}`);
  btn.type = 'button';
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.disabled = disabled;
  btn.appendChild(el('span', null, label));
  if (sub) btn.appendChild(el('span', `gk-chip__sub${zeroSub ? ' gk-chip__sub--zero' : ''}`, sub));
  btn.onclick = onClick;
  return btn;
}

function renderLimits() {
  const out = frag();
  const c = state.constraints;
  const base = basePool();
  // A limit's count is how many games would be left if you chose it. Wants are
  // not included, because they don't remove games.
  const ctxFor = (skip) => applyFilters(base, constraintPreds(c, skip));

  // A row of chips where "Any" clears the value. Each count applies all the
  // other limits.
  const valueRow = (skip, values, current, key, fmt, sectionId, countFn) => {
    const ctx = ctxFor(skip);
    const grid = el('div', 'gk-chips');
    const mk = (val, label) => {
      const on = current === val;
      const count = val === null ? ctx.length : ctx.filter((g) => countFn(g, val)).length;
      return chip({
        label,
        sub: String(count),
        on,
        empty: count === 0 && !on,
        zeroSub: count === 0 && !on,
        onClick: () => {
          const was = current;
          setConstraint({ [key]: val });
          if (was == null && val != null) advanceFrom(sectionId);
        },
      });
    };
    grid.appendChild(mk(null, 'Any'));
    values.forEach((v) => grid.appendChild(mk(v, String(fmt(v)))));
    return grid;
  };

  // players
  out.appendChild(
    makeSection(
      SECTIONS.players,
      'How many of us are playing?',
      !!c.players,
      valueRow(
        'players',
        rank.PLAYER_COUNTS,
        c.players,
        'players',
        (v) => (v === 8 ? '8+' : v),
        SECTIONS.players,
        (g, v) => fitsPlayers(g, v, c.playerFit)
      )
    )
  );

  // player fit. Always shown, but there is nothing to choose until a number of
  // players is set.
  {
    const ctx = ctxFor('players');
    const grid = el('div', 'gk-chips');
    [['best', 'Best'], ['rec', 'Recommended'], ['supported', 'Playable']].forEach(([val, label]) => {
      const on = c.playerFit === val;
      const count = ctx.filter((g) => fitsPlayers(g, c.players, val)).length;
      grid.appendChild(
        chip({
          label,
          sub: c.players ? String(count) : '',
          on,
          empty: count === 0 && !on,
          zeroSub: count === 0 && !on,
          disabled: !c.players,
          onClick: () => {
            const was = c.playerFit;
            setConstraint({ playerFit: val });
            if (was !== val) advanceFrom(SECTIONS.fit);
          },
        })
      );
    });
    const title = c.players
      ? `How good does it need to be with ${c.players === 8 ? '8+' : c.players} player${c.players === 1 ? '' : 's'}?`
      : 'How good does it need to be with that many players?';
    const fitBody = el('div');
    if (!c.players) fitBody.appendChild(el('p', 'gk-hint', 'Choose the number of players first.'));
    fitBody.appendChild(grid);
    out.appendChild(makeSection(SECTIONS.fit, title, !!c.players, fitBody));
  }

  // weight
  {
    const ctx = ctxFor('weight');
    const grid = el('div', 'gk-chips');
    WEIGHT_BUCKETS.forEach((bk) => {
      const on = c.wKey === bk.key;
      // Counts everything up to this level, because the limit is a maximum.
      const count = bk.hi >= 99 ? ctx.length : ctx.filter((g) => !g.weight || g.weight < bk.hi).length;
      grid.appendChild(
        chip({
          label: bk.label,
          sub: String(count),
          on,
          empty: count === 0 && !on,
          zeroSub: count === 0 && !on,
          onClick: () => {
            const was = c.wKey;
            setConstraint({ wKey: bk.key });
            if (was === 'any' && bk.key !== 'any') advanceFrom(SECTIONS.weight);
          },
        })
      );
    });
    out.appendChild(
      makeSection(SECTIONS.weight, 'How complicated can it be?', c.wKey !== 'any', grid)
    );
  }

  // time
  out.appendChild(
    makeSection(
      SECTIONS.time,
      'How long have we got?',
      !!c.maxTime,
      valueRow('time', TIME_CAPS, c.maxTime, 'maxTime', (v) => `≤ ${v}m`, SECTIONS.time, (g, v) => {
        const t = timeOf(g);
        return !t || t <= v;
      })
    )
  );

  // age
  out.appendChild(
    makeSection(
      SECTIONS.age,
      'How old is the youngest player?',
      !!c.minAge,
      valueRow('age', rank.AGE_LIMITS, c.minAge, 'minAge', (v) => `${v}+`, SECTIONS.age, rank.fitsAge)
    )
  );

  // sort. Always has a value, so the badge is always filled.
  {
    const grid = el('div', 'gk-chips');
    [
      ['rating', 'BGG rating', 'highest first'],
      ['rank', 'BGG rank', 'best first'],
      ['plays', 'Plays this month', 'highest first'],
    ].forEach(([val, label, hint]) => {
      grid.appendChild(
        chip({
          label,
          sub: hint,
          on: state.sortBy === val,
          empty: false,
          onClick: () => setState({ sortBy: val, pickId: null }),
        })
      );
    });
    out.appendChild(makeSection(SECTIONS.sort, 'What should we sort by?', true, grid));
  }

  return out;
}

/* --- board ---------------------------------------------------------------- */
function buildBoard() {
  const main = el('main', 'gk-main');
  // The introduction: what the site is, how to use it, and that no section is
  // required. It is in the page and not the sticky header, which already takes
  // two rows on a phone. It also holds the page's only h1.
  const intro = el('div', 'gk-intro');
  intro.appendChild(knightGlyph('gk-intro__mark'));
  const introText = el('div', 'gk-intro__text');
  introText.appendChild(el('h1', 'gk-lede', 'What should we play tonight?'));
  introText.appendChild(el('p', 'gk-lede__sub',
    'Answer as many of these as you like, then press “Pick a game”.'));
  intro.appendChild(introText);
  main.appendChild(intro);
  main.appendChild(renderShelves());
  main.appendChild(renderWants());
  main.appendChild(renderLimits());

  const bar = el('div', 'gk-bar');
  const note = fitNote();
  if (note) bar.appendChild(el('div', 'gk-bar__note', note));
  const inner = el('div', 'gk-bar__inner');
  const deal = el('button', 'gk-deal');
  deal.type = 'button';
  deal.appendChild(el('span', null, 'Pick a game'));
  // The same drawing as the header, so it does not depend on a font.
  deal.appendChild(knightGlyph('gk-deal__knight'));
  deal.disabled = remaining().length === 0;
  deal.onclick = openVerdict;
  inner.appendChild(deal);
  bar.appendChild(inner);
  return { main, bar };
}

/* --- verdict -------------------------------------------------------------- */
function buildVerdict() {
  const main = el('main', 'gk-main gk-main--verdict');
  const ranked = sortGames(remaining());
  const hero = ranked.find((g) => g.id === state.pickId) || ranked[0];

  const actions = el('div', 'gk-vactions');
  const back = el('button', 'gk-vbtn');
  back.type = 'button';
  back.appendChild(el('span', 'gk-vbtn__glyph', '←'));
  back.appendChild(el('span', null, 'Change answers'));
  back.onclick = goBack;
  actions.appendChild(back);
  if (ranked.length > 1) {
    const again = el('button', 'gk-vbtn');
    again.type = 'button';
    again.appendChild(el('span', null, 'Pick another'));
    again.appendChild(el('span', 'gk-vbtn__glyph', '↻'));
    again.onclick = () => {
      // Choose from the top of the ranking, not from every game left. In 600
      // simulated sessions with five wants, choosing from every game gave one
      // that matched at most one want 37.6% of the time (average 1.89 of 5).
      // Choosing from the top ten gave 0% (average 3.73).
      //
      // Choosing only from the best matching games does not work either: with
      // five wants that is often one or two games, so the same ones keep coming
      // up.
      const pool = ranked.slice(0, DEAL_WINDOW).filter((g) => !hero || g.id !== hero.id);
      if (pool.length) setState({ pickId: pool[Math.floor(Math.random() * pool.length)].id });
    };
    actions.appendChild(again);
  }
  main.appendChild(actions);

  if (!hero) {
    const card = el('section', 'gk-empty');
    card.appendChild(el('h1', 'gk-empty__title', 'No games left'));
    card.appendChild(
      el('p', 'gk-empty__body', 'None of these games fit all your limits. Try changing the time, the complexity or the number of players.')
    );
    const row = el('div', 'gk-empty__actions');
    const toBoard = el('button', 'gk-btn-ink', 'Change answers');
    toBoard.type = 'button';
    toBoard.onclick = goBack;
    const clear = el('button', 'gk-btn-outline', 'Clear answers');
    clear.type = 'button';
    clear.onclick = resetAll;
    row.appendChild(toBoard);
    row.appendChild(clear);
    card.appendChild(row);
    main.appendChild(card);
    return main;
  }

  // hero card
  const card = el('section', 'gk-hero');
  const label = el('div', 'gk-hero__label');
  label.appendChild(el('span', 'gk-hero__dot'));
  label.appendChild(el('span', 'gk-hero__labeltext', 'Tonight’s game'));
  card.appendChild(label);

  const row = el('div', 'gk-hero__row');
  row.appendChild(tile(hero, 96));
  const text = el('div', 'gk-hero__text');
  text.appendChild(el('h1', 'gk-hero__title', hero.name));
  text.appendChild(el('div', 'gk-hero__meta', metaLine(hero)));
  text.appendChild(tagRow(hero, true));
  text.appendChild(whyBlock(hero));
  const owners = ownersLine(hero);
  if (owners) text.appendChild(el('div', 'gk-hero__owners', owners));
  row.appendChild(text);
  card.appendChild(row);

  const foot = el('div', 'gk-hero__foot');
  const cta = el('a', 'gk-hero__cta', 'Rules & photos on BGG ↗');
  cta.href = `https://boardgamegeek.com/boardgame/${hero.id}`;
  cta.target = '_blank';
  cta.rel = 'noopener';
  foot.appendChild(cta);
  card.appendChild(foot);
  main.appendChild(card);

  // shortlist
  const rest = ranked.filter((g) => g.id !== hero.id);
  if (rest.length) {
    const sec = el('section', 'gk-shortlist');
    const head = el('div', 'gk-shortlist__head');
    head.appendChild(el('span', 'gk-shortlist__title', 'Other options'));
    const byLabel = state.sortBy === 'plays' ? 'plays this month' : state.sortBy;
    // Show the match first when there are wants, since that decides the order.
    // The sort score only breaks ties.
    const order = answeredWants() > 0 ? `best match, then ${byLabel}` : `by ${byLabel}`;
    head.appendChild(el('span', 'gk-shortlist__count', `${rest.length} · ${order}`));
    sec.appendChild(head);

    const rows = el('div', 'gk-rows');
    (state.showAll ? rest : rest.slice(0, SHORTLIST)).forEach((g) => {
      const btn = el('button', 'gk-row');
      btn.type = 'button';
      btn.appendChild(tile(g, 44));
      const t = el('span', 'gk-row__text');
      t.appendChild(el('span', 'gk-row__name', g.name));
      t.appendChild(el('span', 'gk-row__meta', metaLine(g)));
      btn.appendChild(t);
      btn.appendChild(
        el('span', `gk-row__tag${fitTier(g) === 3 ? ' gk-row__tag--fit' : ''}`, sortTag(g, true))
      );
      btn.onclick = () => openSheet(g);
      rows.appendChild(btn);
    });
    sec.appendChild(rows);
    if (!state.showAll && rest.length > SHORTLIST) {
      const more = el('button', 'gk-more', `Show all ${rest.length}`);
      more.type = 'button';
      more.onclick = () => {
        setState({ showAll: true });
        // This button is gone now, so carry on from the first row it revealed.
        document.querySelectorAll('.gk-row')[SHORTLIST].focus({ preventScroll: true });
      };
      sec.appendChild(more);
    }
    main.appendChild(sec);
  }

  return main;
}

/* --- quick-look sheet ----------------------------------------------------- */
function renderSheet() {
  const root = $('#gkSheetRoot');
  root.textContent = '';
  const g = state.sheetGame;
  // While the sheet is open, the browser keeps clicks, tab stops and screen
  // readers out of the page behind it.
  ['.gk-header', '#gkRoot', '#gkBarRoot'].forEach((sel) => { $(sel).inert = Boolean(g); });
  if (!g) return;

  const backdrop = el('div', 'gk-sheet-backdrop');
  backdrop.onclick = goBack;

  const sheet = el('div', 'gk-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', g.name);
  sheet.onclick = (e) => e.stopPropagation();

  const head = el('div', 'gk-sheet__head');
  head.appendChild(tile(g, 72));
  const titles = el('span', 'gk-sheet__titles');
  titles.appendChild(el('span', 'gk-sheet__name', g.name));
  titles.appendChild(el('span', 'gk-sheet__meta', metaLine(g)));
  head.appendChild(titles);
  const close = el('button', 'gk-sheet__close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.onclick = goBack;
  head.appendChild(close);
  sheet.appendChild(head);

  const body = el('div', 'gk-sheet__body');
  body.appendChild(tagRow(g));
  body.appendChild(whyBlock(g));
  const owners = ownersLine(g);
  if (owners) body.appendChild(el('div', 'gk-sheet__owners', owners));
  const foot = el('div', 'gk-sheet__foot');
  const cta = el('a', 'gk-sheet__cta', 'View on BGG ↗');
  cta.href = `https://boardgamegeek.com/boardgame/${g.id}`;
  cta.target = '_blank';
  cta.rel = 'noopener';
  foot.appendChild(cta);
  body.appendChild(foot);
  sheet.appendChild(body);

  backdrop.appendChild(sheet);
  root.appendChild(backdrop);
}

function resetAll() {
  setState({
    answers: {},
    pickId: null,
    constraints: { ...rank.NO_LIMITS },
  });
}

let shown = { view: 'board', sheetGame: null }; // what the last render drew

function render() {
  const spot = focusSpot();
  const root = $('#gkRoot');
  const barRoot = $('#gkBarRoot');

  if (!state.data) {
    root.replaceChildren(el('div', 'gk-loading', 'Loading games…'));
    barRoot.replaceChildren();
    renderSheet();
    return;
  }

  // Build everything first, then swap it in with one replaceChildren().
  // Emptying the roots first would make the page zero height for a moment, and
  // the browser would scroll to the top.
  const keepY = window.scrollY;
  const built = state.view === 'board' ? buildBoard() : { main: buildVerdict(), bar: null };

  // The header only stays in view on the board.
  $('.gk-header').classList.toggle('gk-header--flat', state.view === 'verdict');

  // Link the GitHub icon to the repo named in the data. Data fetched before the
  // site block existed has no repo, so the link in index.html stays.
  const repoUrl = state.data.site && state.data.site.repoUrl;
  if (repoUrl) $('.gk-gh').href = repoUrl;

  renderLive();
  root.replaceChildren(built.main);
  if (built.bar) barRoot.replaceChildren(built.bar);
  else barRoot.replaceChildren();
  renderSheet();
  // The introduction card was just rebuilt, so observe the new one.
  watchIntroMark();

  if (state.sheetGame && !shown.sheetGame) {
    sheetOpener = spot;
    $('.gk-sheet__close').focus();
  } else if (!state.sheetGame && shown.sheetGame && state.view === shown.view) restoreFocus(sheetOpener);
  else if (state.view === shown.view) restoreFocus(spot);
  else if (state.view === 'verdict') focusHeading();
  else $('.gk-deal').focus({ preventScroll: true });
  shown = { view: state.view, sheetGame: state.sheetGame };

  // If the swap still moved the page, because it got shorter, scroll back. Not
  // during a guided scroll, which sets the position itself.
  if (state.view === 'board' && !guide.progScroll && window.scrollY !== keepY) {
    window.scrollTo(0, keepY);
  }
}

/* ------------------------------------------------------- knight hand-off -- */
// Shows the header's knight once the introduction card's knight has scrolled
// off. It watches the knight and not the whole card, so the swap happens as it
// leaves. rootMargin accounts for the sticky header.
let markWatcher = null;

function watchIntroMark() {
  const header = $('.gk-mark');
  if (!header) return;
  if (markWatcher) markWatcher.disconnect();

  // The results have no introduction card, so always show the header's knight.
  const introMark = $('.gk-intro__mark');
  if (!introMark || typeof IntersectionObserver !== 'function') {
    header.classList.remove('gk-mark--tucked');
    return;
  }

  markWatcher = new IntersectionObserver(
    ([entry]) => header.classList.toggle('gk-mark--tucked', entry.isIntersecting),
    { rootMargin: `-${headerH()}px 0px 0px 0px`, threshold: 0 }
  );
  markWatcher.observe(introMark);
}

/* ----------------------------------------------------------------- boot -- */
async function boot() {
  render();
  try {
    state.data = await loadData();
    Object.assign(state, fromHash(location.hash, shelfIds())); // all shelves on, unless the link says
    const { view = 'board', sheet = null, pick = null } = history.state || {};
    Object.assign(state, { view, sheetGame: gameById(sheet), pickId: pick });
  } catch (e) {
    $('#gkRoot').replaceChildren(el('div', 'gk-loading', `Could not load the games. ${e.message}`));
    return;
  }
  render();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.sheetGame) goBack();
  });
  syncUrl();
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', onPopState);

  guide.scrollRef = window.scrollY;
  window.addEventListener(
    'scroll',
    () => {
      guide.lastActivity = Date.now();
      if (guide.progScroll) return;
      if (Math.abs(window.scrollY - guide.scrollRef) > 120) guide.armed = false;
    },
    { passive: true }
  );
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) =>
    window.addEventListener(ev, () => { guide.lastActivity = Date.now(); }, { passive: true })
  );
  setInterval(checkIdle, 400);
}

// The service worker makes the page installable and lets it open offline. It is
// registered after boot so the app never waits for it. Browsers without service
// workers skip this. See sw.js for the caching rules.
function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!location.protocol.startsWith('http')) return;
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // Without the worker only offline use is lost, so don't log an error.
  });
}

boot();
registerWorker();
