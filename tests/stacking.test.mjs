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

test('Draw 3: tapping the stock twice quickly never shows a drawn card behind the stock', async () => {
  const g = await open();
  // Taps sent from the page, so the second draw lands a set time after the first.
  const log = await g.page.evaluate(() => new Promise(done => {
    const stock = document.querySelector('.slot');
    const tap = () => {
      const r = stock.getBoundingClientRect(), o = { bubbles: true, pointerId: 1, isPrimary: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
      stock.dispatchEvent(new PointerEvent('pointerdown', o)); stock.dispatchEvent(new PointerEvent('pointerup', o));
    };
    const cards = [...document.querySelectorAll('.card')], log = [], t0 = performance.now();
    let second = null;
    const tick = () => {
      log.push({ t: performance.now() - t0, second, z: cards.map(e => +e.style.zIndex), r: cards.map(e => e.getBoundingClientRect().toJSON()), s: stock.getBoundingClientRect().toJSON() });
      if (performance.now() - t0 < 700) requestAnimationFrame(tick); else done(log);
    };
    tap();                                             // first draw: D, E, F leave the stock
    setTimeout(() => { second = performance.now() - t0; tap(); }, 60); // second draw while they're still on the way
    tick();
  }));
  const S = await g.page.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
  assert.deepEqual(S.w.slice(3, 6), [D, E, F], 'both draws happened');
  assert.equal(S.w.length, 9);
  const over = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  let checked = 0;
  for (const { t, second, z, r, s } of log) {
    if (second == null) continue;
    const top = Math.max(...S.s.map(c => z[c]));      // the stock's top card
    for (const c of S.w) {
      if (over(r[c], s) < 1) continue;
      checked++;
      assert.ok(z[c] > top, `at ${t.toFixed(0)} ms card ${c}, on its way out of the stock, is behind it (${z[c]} under ${top})`);
    }
  }
  assert.ok(checked > 0, 'some drawn card was still over the stock after the second tap');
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
  const upAt = await g.page.evaluate(() => performance.now());
  await g.page.mouse.up();                          // nowhere it can go, so it flies back to the waste
  await g.page.waitForTimeout(120);
  const log = await g.stop();
  const held = log.filter(s => s.t < upAt), back = log.filter(s => s.t > upAt + 20);
  assert.ok(held.length > 5 && back.length > 2, 'the log covers the drag and the return');
  for (const { t, z } of held)
    assert.ok(z[F] >= 1000, `${(t - log[0].t).toFixed(0)} ms into the drag the dragged card sank to ${z[F]}`);
  for (const { t, z } of back)
    assert.ok(z[F] > tab, `${(t - upAt).toFixed(0)} ms after letting go the returning card is at ${z[F]}, under the board's cards (${tab})`);
  const S = await g.page.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
  assert.equal(S.w[S.w.length - 1], F, 'the card went back to the waste');
  assert.deepEqual(g.errors, []);
  await g.ctx.close();
});
