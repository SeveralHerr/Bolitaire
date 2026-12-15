import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

// Cards that are moving sit above the rest until they land. These tests check that no card swaps
// above or below another while that happens (the flicker that showed in the Draw 3 waste fan).
const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'klondike-swirl-v1';
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

// Cards: c / 13 is the suit, c % 13 + 1 the rank. 13 = ace of hearts, 39 = ace of clubs.
// Draw 3 with A, B, C fanned in the waste and D, E, F on top of the stock (D drawn first, so F,
// the ace of hearts, lands on top of the fan). A spare ace on column 6 keeps the game from being stuck.
const A = 5, B = 18, C = 31, D = 44, E = 6, F = 13;
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 860 }, deviceScaleFactor: 1, hasTouch: false });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(URL);
  await page.click('#d3');
  await page.click('#playBtn');
  await page.waitForTimeout(1600);
  await page.evaluate(([k, waste, stockTop]) => {
    const d = JSON.parse(localStorage.getItem(k)), S = d.S;
    const mine = [...waste, ...stockTop, 39];
    for (const a of [...S.t, ...S.f, S.s, S.w]) for (const c of mine) { const i = a.indexOf(c); if (i >= 0) a.splice(i, 1); }
    S.t[6].push(39); S.w.push(...waste); S.s.push(...stockTop);
    for (const a of S.t) if (a.length) S.up[a[a.length - 1]] = true;
    S.w.forEach(c => (S.up[c] = true)); S.s.forEach(c => (S.up[c] = false));
    S.wf = 3;
    localStorage.setItem(k, JSON.stringify(d));
  }, [KEY, [A, B, C], [F, E, D]]);
  await page.reload();
  await page.click('#playBtn');
  await page.waitForTimeout(800);
  // Where a card will rest (its target, not where it is mid-flight).
  const spot = (c, fx = 0.5, fy = 0.5) => page.evaluate(([c, fx, fy]) => {
    const e = document.querySelector(`.card[data-c="${c}"]`), b = document.getElementById('board').getBoundingClientRect();
    return { x: b.left + e._x + e.offsetWidth * fx, y: b.top + e._y + e.offsetHeight * fy };
  }, [c, fx, fy]);
  // Records every card's z-index each frame until stopped.
  const record = () => page.evaluate(() => {
    const log = window.__zlog = [];
    const tick = () => {
      log.push({ t: performance.now(), z: [...document.querySelectorAll('.card')].map(e => +e.style.zIndex) });
      if (window.__zlog === log) requestAnimationFrame(tick);
    };
    tick();
  });
  const stop = () => page.evaluate(() => { const l = window.__zlog; window.__zlog = null; return l; });
  const drawStock = async () => { const s = await spot(D); await page.mouse.click(s.x, s.y); };
  return { ctx, page, errors, spot, record, stop, drawStock };
}

test('Draw 3: playing the top waste card right after a draw keeps the fan in order', async () => {
  const g = await open();
  await g.drawStock();
  await g.record();
  await g.page.waitForTimeout(200);                 // F has about landed; the drawn cards are still raised
  const p = await g.spot(F, 0.85);                  // the part of F no other card covers
  await g.page.mouse.dblclick(p.x, p.y);            // double click sends the ace of hearts up
  await g.page.waitForTimeout(600);
  const log = await g.stop();
  const S = await g.page.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
  assert.deepEqual(S.w.slice(-5), [A, B, C, D, E], 'the waste holds A to E');
  assert.ok(S.f.some(f => f.length === 1 && f[0] === F), 'the ace went up');
  for (const { t, z } of log) {
    const fan = [A, B, C, D, E].map(c => z[c]);
    for (let i = 1; i < fan.length; i++)
      assert.ok(fan[i] > fan[i - 1], `at ${(t - log[0].t).toFixed(0)} ms the waste stacks out of order: ${fan.join(', ')}`);
  }
  assert.deepEqual(g.errors, []);
  await g.ctx.close();
});

test('Draw 3: a card picked up right after a draw stays on top while dragged, and on the way back', async () => {
  const g = await open();
  await g.drawStock();
  await g.page.waitForTimeout(200);
  const from = await g.spot(F, 0.85);
  const to = await g.spot(39, 0.5, 0.5);            // over column 6, where an ace can't go
  const tab = await g.page.evaluate(() => Math.max(...[...document.querySelectorAll('.card')].map(e => +e.style.zIndex).filter(z => z < 400)));
  await g.page.mouse.move(from.x, from.y);
  await g.page.mouse.down();
  for (let k = 1; k <= 6; k++) await g.page.mouse.move(from.x + (to.x - from.x - 60) * k / 6, from.y + (to.y - from.y) * k / 6);
  await g.record();
  await g.page.waitForTimeout(450);                 // hold past the time the drawn cards settle
  await g.page.mouse.up();                          // nowhere it can go, so it flies back to the waste
  await g.page.waitForTimeout(120);
  const log = await g.stop();
  const up = log.findIndex(s => s.z[F] < 1000);
  assert.ok(up > 0, 'the drop shows in the log');
  for (const { t, z } of log.slice(0, up))
    assert.ok(z[F] >= 1000, `at ${(t - log[0].t).toFixed(0)} ms the dragged card sank to ${z[F]}`);
  for (const { t, z } of log.slice(up))
    assert.ok(z[F] > tab, `at ${(t - log[0].t).toFixed(0)} ms the returning card is at ${z[F]}, under the board's cards (${tab})`);
  const S = await g.page.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
  assert.equal(S.w[S.w.length - 1], F, 'the card went back to the waste');
  assert.deepEqual(g.errors, []);
  await g.ctx.close();
});
