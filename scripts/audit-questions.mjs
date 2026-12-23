// Prints how many of your games match each want.
//
//   npm run audit
//
// This never fails, because the numbers depend on which games you own. The
// checks that apply to everybody are in the tests.
//
// What to look for:
//
//   0 or a very low count   The search text may not match BGG's wording. It is
//                           a substring match that ignores case, so 'Draft'
//                           finds "Card Drafting" but 'Trick Taking' does not
//                           find "Trick-taking". Check a game that should match
//                           before deciding you don't own any.
//   above about half        Choosing this option hardly changes the order. It
//                           may cover several things that should be separate.
//                           This is normal in single-choice questions, where
//                           every game falls under one of a few answers.
//   coverage below 100%     Some games match no option in the question. That is
//                           fine: they get no point there and are not removed.
//                           Don't widen an option just to raise this number.

import { readFileSync } from 'node:fs';
import { QUESTIONS } from '../js/questions.js';

const data = JSON.parse(readFileSync(new URL('../data/games.json', import.meta.url), 'utf8'));
const games = data.games;
const N = games.length;
const pct = (n) => `${Math.round((n / N) * 100)}%`;
const bar = (n) => '#'.repeat(Math.round((n / N) * 24)).padEnd(24, '.');

const DEAD_AT = 5; // an option this small cannot meaningfully rank anything
const BROAD_AT = 0.5; // half the shelf

console.log(`\nShelf: ${N} games from ${data.collections.length} collections (fetched ${data.generatedAt})\n`);

const notes = [];

for (const q of QUESTIONS) {
  console.log(`${q.title}   [${q.type}]`);
  for (const o of q.options) {
    const n = games.filter(o.match).length;
    const flags = [];
    if (n <= DEAD_AT) flags.push(n === 0 ? 'NOTHING MATCHES' : 'very narrow');
    // In a single-choice question one large answer is normal, so only check
    // multi-select questions.
    if (q.type === 'multi' && n / N > BROAD_AT) flags.push('very broad');
    if (flags.length) notes.push(`${q.id}/${o.id} (${n}, ${pct(n)}): ${flags.join(', ')}`);
    console.log(
      `  ${o.label.padEnd(26)} ${String(n).padStart(4)} ${pct(n).padStart(5)}  ${bar(n)}` +
      (flags.length ? `  <- ${flags.join(', ')}` : '')
    );
  }
  const covered = games.filter((g) => q.options.some((o) => o.match(g)));
  console.log(`  ${'coverage'.padEnd(26)} ${String(covered.length).padStart(4)} ${pct(covered.length).padStart(5)}`);
  if (covered.length < N) {
    const missed = games.filter((g) => !q.options.some((o) => o.match(g))).map((g) => g.name);
    console.log(`  reachable by nothing here: ${missed.join(', ')}`);
  }
  console.log('');
}

if (notes.length) {
  console.log('Check these:');
  for (const n of notes) console.log(`  ${n}`);
  console.log('\nNone of these fail the build. See the notes at the top of this script.\n');
} else {
  console.log('No options to look at.\n');
}
