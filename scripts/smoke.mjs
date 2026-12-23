// smoke.mjs
// Drives the real page in your installed Chrome: boot, toggle a shelf, answer a
// want, clear, get a verdict, go Back, check keyboard focus, then open it
// offline. Local only, on purpose: CI does not run it and playwright-core is not
// a dependency.
//
//   npm install --no-save playwright-core
//   npm run smoke

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const { chromium } = await import('playwright-core').catch(() => {
  console.error('Needs playwright-core: npm install --no-save playwright-core');
  process.exit(1);
});

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

// Its own server, so it can be shut down for the offline check. no-store keeps
// the HTTP cache from covering for a file the service worker failed to precache.
// `hang` accepts requests and never answers, like a phone with a weak signal.
let hang = false;
let failData = false;
const server = createServer(async (req, res) => {
  if (hang) return;
  const { pathname } = new URL(req.url, 'http://localhost');
  const path = pathname === '/' ? '/index.html' : pathname;
  try {
    if (failData && path.endsWith('games.json')) throw new Error('told to fail');
    const body = await readFile(new URL(`..${path}`, import.meta.url));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/plain', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((done) => { server.listen(0, '127.0.0.1', done); });

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  const poolSize = async () => (await page.locator('.gk-live__total').innerText()).trim();
  const wantsOn = () => page.locator('.gk-option--on').count();

  await page.goto(`http://localhost:${server.address().port}/`);
  await page.locator('.gk-option').first().waitFor();
  console.log('✓ boots');

  // On a phone the page must stay where it is while someone reads it, and only
  // move on after the first pick in a section.
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await phone.goto(page.url());
  await phone.locator('.gk-option').first().waitFor();
  const scrollY = () => phone.evaluate('window.scrollY');
  await phone.waitForTimeout(4500);
  assert.equal(await scrollY(), 0, 'the page scrolled before anyone touched it');
  await phone.mouse.move(200, 500);
  await phone.mouse.wheel(0, 300);
  await phone.waitForTimeout(500);
  const reading = await scrollY();
  await phone.waitForTimeout(4500);
  assert.equal(await scrollY(), reading, 'the page scrolled while someone was reading');
  await phone.locator('.gk-option').first().click();
  await phone.waitForTimeout(1500);
  const next = await scrollY();
  assert.ok(next > reading, 'the first pick did not move on to the next section');
  await phone.locator('.gk-option--on').first().click();
  await phone.locator('.gk-option').first().click();
  await phone.mouse.wheel(0, -400);
  await phone.waitForTimeout(1500);
  assert.ok(await scrollY() < next, 'scrolling away did not cancel the move');
  await phone.close();
  console.log('✓ only scrolls after a pick');

  // Only the short count is announced, not the button for every game.
  const announced = page.locator('[aria-live], [role="status"]');
  const status = async () => (await announced.allTextContents()).join(' ').trim();
  assert.equal(await page.locator('[aria-live] button, [role="status"] button').count(), 0,
    'the button for every game is inside a live region');
  const countAtStart = await status();
  assert.match(countAtStart, /^\d+ of \d+ games fit$/);
  await page.locator('.gk-chip', { hasText: '8+' }).first().click();
  assert.notEqual(await status(), countAtStart, 'a limit did not update the announced count');
  await page.locator('.gk-clear').click();
  assert.equal(await status(), countAtStart);
  console.log('✓ announces only the count');

  // The first Tab stop skips the games in the header, and keeps the answers.
  await page.locator('.gk-option').first().click();
  const url = page.url();
  await page.reload();
  await page.locator('.gk-option').first().waitFor();
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').innerText(), 'Skip the list of games');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.gk-shelf__btn:focus').count(), 1, 'the skip button did not lead to the questions');
  assert.equal(page.url(), url, 'the skip button changed the URL');
  await page.locator('.gk-clear').click();
  console.log('✓ the skip button leads to the questions');

  const full = await poolSize();
  const shelf = page.locator('button:has(.gk-shelf__label)').first();
  await shelf.click();
  assert.notEqual(await poolSize(), full, 'turning a shelf off should change the pool');
  await shelf.click();
  assert.equal(await poolSize(), full, 'turning it back on should restore the pool');
  console.log('✓ shelves toggle');

  await page.locator('.gk-option').first().click();
  assert.equal(await wantsOn(), 1, 'a want should switch on');
  await page.locator('.gk-clear').click();
  assert.equal(await wantsOn(), 0, 'clear should switch it off');
  console.log('✓ wants toggle and clear');

  await page.locator('.gk-option').first().click();
  await page.locator('.gk-deal').click();
  const pick = await page.locator('.gk-hero__title').innerText();
  assert.ok(pick.trim(), 'the verdict should name a game');
  await page.getByRole('button', { name: 'Pick another' }).click();
  assert.notEqual(await page.locator('.gk-hero__title').innerText(), pick, 'dealing again should change the game');
  console.log('✓ names a game, and deals another');

  await page.goBack();
  await page.locator('.gk-deal').waitFor();
  assert.equal(await wantsOn(), 1, 'Back should return to the board with the answers kept');
  console.log('✓ Back returns to the board');

  const focused = () => page.evaluate('document.activeElement.className');
  await page.locator('.gk-option').nth(1).press('Enter');
  assert.match(await focused(), /gk-option/, 'a want should keep focus when pressed');
  await page.locator('.gk-strip button').nth(2).press('Enter');
  assert.match(await focused(), /gk-sheet__close/, 'the sheet should take focus');
  await page.keyboard.press('Escape');
  await page.locator('.gk-sheet').waitFor({ state: 'detached' });
  assert.match(await focused(), /gk-tile/, 'closing the sheet should give focus back');
  console.log('✓ keyboard focus survives a click and the sheet');

  const chosen = () => page.locator('.gk-option--on').allInnerTexts();
  const before = await chosen();
  await page.reload();
  await page.locator('.gk-option').first().waitFor();
  assert.deepEqual(await chosen(), before, 'a reload should keep the answers');
  console.log('✓ answers survive a reload');

  // `ready` resolves once the worker is active, which is after it has precached.
  await page.evaluate('navigator.serviceWorker.ready.then(() => true)');
  hang = true;
  await page.reload({ waitUntil: 'commit' });
  await page.locator('.gk-option').first().waitFor();
  hang = false;
  console.log('✓ opens from the saved copy when the connection hangs');

  // Fonts come from another site, which can hang on its own.
  const noFonts = await browser.newPage();
  noFonts.setDefaultTimeout(10000);
  await noFonts.route('**/fonts.googleapis.com/**', () => {});
  await noFonts.goto(page.url(), { waitUntil: 'commit' });
  await noFonts.locator('.gk-option').first().waitFor();
  await noFonts.close();
  console.log('✓ does not wait for the fonts');

  failData = true;
  const failed = await browser.newPage();
  failed.setDefaultTimeout(10000);
  await failed.goto(page.url());
  const retry = failed.getByRole('button', { name: 'Try again' });
  await retry.waitFor();
  failData = false;
  await retry.click();
  await failed.locator('.gk-option').first().waitFor();
  await failed.close();
  console.log('✓ can try again after a failed load');

  server.closeAllConnections();
  await new Promise((done) => { server.close(done); });
  await page.reload();
  await page.locator('.gk-option').first().waitFor();
  console.log('✓ opens offline after one visit');

  assert.deepEqual(errors, [], 'the page threw');
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
