// The "no moves left" screen: whether the deal could have been won, and Replay this deal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium, devices } from 'playwright';
import { deal } from './klondike-ref.mjs';

const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'klondike-swirl-v1';
const WIN = 'This deal was possible to win.';
const LOSE = "This deal couldn't be won, however it was played.";
const UNKNOWN = "Couldn't work out in time whether this deal could be won.";
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

const C = (r, s) => 'SHDC'.indexOf(s) * 13 + 'A23456789TJQK'.indexOf(r);
const save = (pos, extra = {}) => ({ ...pos, wf: 0, sc: pos.f.flat(), score: 40, moves: 60, time: 200, won: false, ...extra });

// A winnable Draw 3 deal (the solver finds a win in a few milliseconds), and a position reached
// from it by careless play where nothing more can be done.
const WIN_DECK = [8, 39, 2, 45, 9, 51, 16, 47, 36, 15, 7, 17, 22, 21, 43, 32, 6, 49, 10, 35, 30, 50, 20, 14, 31, 44, 24, 38, 23, 0, 27, 37, 33, 41, 3, 19, 46, 42, 5, 28, 11, 40, 26, 4, 12, 48, 13, 34, 1, 25, 29, 18];
const WIN_STUCK = {"t":[[],[51],[12,37,10,22,8,33,6,18,4,16,41],[25,50,36,48,34,7,32],[40,11,28,5,42,15,1],[46,19,3],[27,0,23,38,24,44,31,43,29,2]],"f":[[26],[],[39],[13]],"s":[45,9],"w":[14,20,30,35,49,21,17,47],"up":[false,true,true,true,true,false,true,true,true,false,true,false,true,true,true,true,true,true,true,false,true,true,true,false,false,true,true,false,false,true,true,true,true,true,true,true,true,true,false,true,false,true,true,true,false,false,false,true,true,true,true,true],"draw":3};

// A deal where nothing can ever move: red 2-5 on every column, no aces or black 2-4 in the deck.
function deadDeck() {
  const tops = ['2H', '2D', '3H', '3D', '4H', '4D', '5H'].map(x => C(x[0], x[1]));
  const down = ['AS', 'AH', 'AD', 'AC', '2S', '2C', '3S', '3C', '4S', '4C', 'KS', 'KH', 'KD', 'KC', 'QS', 'QH', 'QD', 'QC', 'JS', 'JH', 'JD'].map(x => C(x[0], x[1]));
  const used = new Set([...tops, ...down]), order = []; let k = 0;
  for (let i = 0; i < 7; i++) for (let j = 0; j <= i; j++) order.push(j === i ? tops[i] : down[k++]);
  return [...[...Array(52).keys()].filter(c => !used.has(c)), ...order.reverse()];
}
// A Draw 1 deal the solver can't settle within a few seconds.
const HARD_DECK = [7, 39, 49, 47, 2, 30, 32, 1, 23, 44, 48, 22, 14, 36, 17, 41, 13, 20, 31, 38, 45, 33, 37, 15, 21, 19, 51, 25, 28, 42, 8, 10, 29, 35, 18, 40, 26, 9, 4, 50, 11, 5, 46, 24, 27, 43, 3, 34, 12, 16, 6, 0];

async function open(S, { solveMs, deepMs, device = 'iPhone 13' } = {}) {
  const ctx = await browser.newContext({ ...devices[device] });
  await ctx.addInitScript(([a, b]) => { if (a) window.BOLITAIRE_SOLVE_MS = a; if (b) window.BOLITAIRE_DEEP_MS = b; }, [solveMs, deepMs]);
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(URL);
  await p.evaluate(([k, S]) => localStorage.setItem(k, JSON.stringify({ S, prefs: { music: true, draw: S.draw } })), [KEY, S]);
  await p.reload();
  await p.click('#playBtn');
  await p.waitForSelector('#stuckOv:not([hidden])', { timeout: 5000 });
  return { ctx, p, errors };
}
const verdictIs = (p, text, timeout = 15000) => p.waitForFunction(t => document.getElementById('stuckWhy').textContent === t, text, { timeout });
const stored = p => p.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);

test('a lost game from a winnable deal says so, offers Retry, and keeps the answer after a reload', async () => {
  const { ctx, p, errors } = await open(save(WIN_STUCK, { deck: WIN_DECK }));
  await verdictIs(p, WIN);
  assert.equal(await p.locator('#stuckOv').innerText().then(t => t.includes('face-down')), false, 'no note about the face-down cards');
  assert.equal(await p.locator('#stuckRetry').isVisible(), true);
  assert.equal(await p.locator('#stuckNew').isVisible(), true);
  assert.equal(await p.evaluate(() => window.__bolitaire.job.via), 'worker', 'the check ran off the main thread');
  assert.equal((await stored(p)).verdict, 'win');
  await p.reload(); await p.click('#playBtn');
  await p.waitForSelector('#stuckOv:not([hidden])');
  assert.equal(await p.textContent('#stuckWhy'), WIN, 'shown straight away from the saved answer');
  assert.equal(await p.evaluate(() => window.__bolitaire.job), null, 'no second check needed');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Retry deals the same cards again from the start, in the same draw mode', async () => {
  const { ctx, p, errors } = await open(save(WIN_STUCK, { deck: WIN_DECK }));
  await verdictIs(p, WIN);
  await p.click('#stuckRetry');
  await p.waitForTimeout(400);
  assert.equal(await p.locator('#stuckOv').isVisible(), false);
  const S = await stored(p), want = deal(WIN_DECK, 3);
  assert.deepEqual(S.t, want.t, 'same columns');
  assert.deepEqual(S.up, want.up, 'same cards face up');
  assert.deepEqual(S.s, want.s, 'same deck order');
  assert.deepEqual(S.w, []); assert.deepEqual(S.f.flat(), []);
  assert.equal(S.draw, 3); assert.equal(S.moves, 0); assert.equal(S.won, false);
  assert.deepEqual(S.deck, WIN_DECK, 'still remembers the deal for another retry');
  assert.equal(S.verdict, 'win', 'already knows the answer for this deal');
  assert.equal(await p.locator('.card').count(), 52);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Retry keeps Draw 1 for a Draw 1 deal, and New game deals something else', async () => {
  const start = deal(deadDeck(), 1);
  const { ctx, p } = await open(save(start, { deck: deadDeck(), moves: 0, score: 0 }));
  await verdictIs(p, LOSE, 5000);
  await p.click('#stuckRetry');
  await p.waitForSelector('#stuckOv:not([hidden])', { timeout: 5000 }); // the same dead deal, stuck again
  let S = await stored(p);
  assert.equal(S.draw, 1); assert.deepEqual(S.t, start.t); assert.deepEqual(S.s, start.s); assert.equal(S.verdict, 'lose');
  await p.click('#stuckNew');
  await p.waitForTimeout(400);
  S = await stored(p);
  assert.notDeepEqual(S.deck, deadDeck(), 'a new shuffle');
  // the new deal gets its own check (which may already have finished), not the old answer
  assert.equal(await p.evaluate(() => window.__bolitaire.job.k), `${S.draw}:${S.deck.join(',')}`);
  assert.equal(S.s.length, 24);
  await ctx.close();
});

test('a deal that could never be won says so', async () => {
  const { ctx, p } = await open(save(deal(deadDeck(), 3), { deck: deadDeck(), moves: 0, score: 0 }));
  await verdictIs(p, LOSE, 5000);
  assert.equal(await p.locator('#stuckRetry').isVisible(), true);
  await ctx.close();
});

test('when both checks run out of time it says so, and the game keeps running meanwhile', async () => {
  // A stuck position, labelled with a deal that takes the solver far longer than 2 s + 3 s.
  const stuck = deal(deadDeck(), 1);
  const { ctx, p } = await open(save(stuck, { deck: HARD_DECK }), { solveMs: 2000, deepMs: 3000 });
  assert.equal(await p.textContent('#stuckWhy'), 'Checking whether this deal could be won…');
  // the page stays responsive while the check runs: no timer is held up for long
  const worst = await p.evaluate(() => new Promise(done => {
    let last = performance.now(), worst = 0; const end = last + 1000;
    const tick = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; now < end ? setTimeout(tick, 0) : done(worst); };
    setTimeout(tick, 0);
  }));
  assert.ok(worst < 150, `main thread blocked for ${worst} ms`);
  // the quick check gives up, and the longer one starts while the screen still says it's checking
  await p.waitForFunction(() => window.__bolitaire.job && window.__bolitaire.job.deep, null, { timeout: 6000 });
  assert.equal(await p.textContent('#stuckWhy'), 'Checking whether this deal could be won…');
  await verdictIs(p, UNKNOWN, 8000);
  const S = await stored(p);
  assert.equal(S.verdict, 'unknown'); assert.equal(S.deep, 1);
  assert.equal(await p.locator('#stuckRetry').isVisible(), true);
  await ctx.close();
});

test('if the quick check could not decide, a longer one runs once the player is stuck', async () => {
  const { ctx, p, errors } = await open(save(WIN_STUCK, { deck: WIN_DECK, verdict: 'unknown' }));
  await verdictIs(p, WIN);
  assert.equal(await p.evaluate(() => window.__bolitaire.job.deep), true);
  const S = await stored(p);
  assert.equal(S.verdict, 'win'); assert.equal(S.deep, 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('once the longer check has given up it is not run again', async () => {
  const { ctx, p } = await open(save(WIN_STUCK, { deck: WIN_DECK, verdict: 'unknown', deep: 1 }));
  assert.equal(await p.textContent('#stuckWhy'), UNKNOWN);
  assert.equal(await p.evaluate(() => window.__bolitaire.job), null);
  await ctx.close();
});

test('the replay button says it replays this deal, on one line, even on a small phone', async () => {
  for (const device of ['iPhone SE', 'iPhone 13', 'Pixel 7']) {
    const { ctx, p } = await open(save(WIN_STUCK, { deck: WIN_DECK, verdict: 'win' }), { device });
    assert.equal((await p.textContent('#stuckRetry')).trim(), 'Replay this deal');
    const fit = await p.evaluate(() => { const b = document.getElementById('stuckRetry'), r = b.getBoundingClientRect(), o = document.getElementById('stuckNew').getBoundingClientRect();
      return { h: r.height, newH: o.height, over: b.scrollWidth > b.clientWidth, inView: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth }; });
    assert.ok(!fit.over && fit.h <= fit.newH + 1, `${device}: label wraps or spills (${JSON.stringify(fit)})`);
    assert.ok(fit.inView, `${device}: button off screen`);
    await ctx.close();
  }
});

test('an older saved game without its deal shows no verdict and no Retry', async () => {
  const st = deal(deadDeck(), 1);
  const { ctx, p } = await open(save(st));
  assert.equal(await p.locator('#stuckWhy').isVisible(), false);
  assert.equal(await p.locator('#stuckRetry').isVisible(), false);
  assert.equal(await p.locator('#stuckNew').isVisible(), true);
  await ctx.close();
});

test('a fresh deal is checked in the background and the answer saved before any loss', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(() => { window.BOLITAIRE_SOLVE_MS = 3000; });
  const p = await ctx.newPage();
  await p.goto(URL);
  await p.click('#playBtn');
  await p.waitForFunction(k => { const S = JSON.parse(localStorage.getItem(k) || '{}').S; return S && S.deck && S.verdict; }, KEY, { timeout: 10000 });
  const S = await stored(p);
  assert.ok(['win', 'lose', 'unknown'].includes(S.verdict));
  assert.equal(S.deck.length, 52);
  assert.equal(await p.locator('#stuckOv').isVisible(), false, 'nothing shown while playing');
  await ctx.close();
});
