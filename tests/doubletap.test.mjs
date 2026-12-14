import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium, devices } from 'playwright';

// Double tap (touch) or double click (mouse) sends a card to a foundation.
const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'klondike-swirl-v1';
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

// Cards: c / 13 is the suit, c % 13 + 1 the rank. 0 = ace of spades, 1 = two of spades.
// Opens a game in the given draw mode, then lays out: `top` on top of column 0, `waste` as the
// waste pile (last is on top), and a spare ace (39) on column 6 so the game is never stuck.
async function open(draw, { top = [], waste = [] } = {}, device = 'Pixel 7') {
  const ctx = await browser.newContext({ ...devices[device] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(URL);
  await page.click(draw === 1 ? '#d1' : '#d3');
  await page.click('#playBtn');
  await page.waitForTimeout(1600);
  await page.evaluate(([k, top, waste, draw]) => {
    const d = JSON.parse(localStorage.getItem(k)), S = d.S;
    const mine = [...top, ...waste, 39];
    for (const a of [...S.t, ...S.f, S.s, S.w]) for (const c of mine) { const i = a.indexOf(c); if (i >= 0) a.splice(i, 1); }
    S.t[0].push(...top); S.t[6].push(39); S.w.push(...waste);
    for (const a of S.t) if (a.length) S.up[a[a.length - 1]] = true;
    S.w.forEach(c => (S.up[c] = true));
    S.wf = draw === 3 ? Math.min(3, S.w.length) : 0;
    localStorage.setItem(k, JSON.stringify(d));
  }, [KEY, top, waste, draw]);
  await page.reload();
  await page.click('#playBtn');
  await page.waitForTimeout(500);
  const state = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
  const at = async (c, fx = 0.5) => {
    const b = await page.locator(`.card[data-c="${c}"]`).boundingBox();
    return { x: b.x + b.width * fx, y: b.y + b.height * 0.5 };
  };
  const tap2 = async c => { const p = await at(c, 0.7); await page.touchscreen.tap(p.x, p.y); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(400); };
  const click2 = async c => { const p = await at(c, 0.7); await page.mouse.dblclick(p.x, p.y); await page.waitForTimeout(400); };
  return { ctx, page, errors, state, at, tap2, click2 };
}

for (const draw of [1, 3]) {
  test(`Draw ${draw}: double tap sends a column card and the waste card up, and undo takes it back`, async () => {
    const g = await open(draw, { top: [0], waste: [1] });
    const s0 = await g.state();

    await g.tap2(0);                                    // ace of spades from column 0, by touch
    let S = await g.state();
    assert.deepEqual(S.f.find(f => f.length), [0]);
    assert.equal(S.t[0].includes(0), false);
    assert.equal(S.moves, s0.moves + 1);
    assert.equal(S.score, s0.score + 10);               // scored like a drag to a foundation

    await g.click2(1);                                  // two of spades from the waste, by mouse
    S = await g.state();
    assert.deepEqual(S.f.find(f => f.length), [0, 1]);
    assert.equal(S.w.includes(1), false);
    assert.equal(S.moves, s0.moves + 2);

    await g.page.click('#undoBtn');
    await g.page.waitForTimeout(300);
    S = await g.state();
    assert.deepEqual(S.f.find(f => f.length), [0]);
    assert.equal(S.w[S.w.length - 1], 1);

    assert.equal(await g.page.$eval('#stuckOv', e => e.hidden), true);
    assert.deepEqual(g.errors, []);
    await g.ctx.close();
  });

  test(`Draw ${draw}: a double tap on a card with no foundation to go to shakes and moves nothing`, async () => {
    const g = await open(draw, { top: [5], waste: [7] });  // six and eight of spades: no foundation takes them
    const s0 = await g.state();
    const p = await g.at(5, 0.7);
    await g.page.touchscreen.tap(p.x, p.y);
    await g.page.touchscreen.tap(p.x, p.y);
    await g.page.waitForFunction(() => document.querySelector('.card[data-c="5"]').classList.contains('shake'), null, { timeout: 1000 });
    await g.click2(7);
    const S = await g.state();
    assert.equal(S.moves, s0.moves);
    assert.deepEqual(S.f, s0.f);
    assert.equal(S.t[0][S.t[0].length - 1], 5);
    assert.equal(S.w[S.w.length - 1], 7);
    assert.deepEqual(g.errors, []);
    await g.ctx.close();
  });
}

test('one tap, a slow second tap, or taps on two different cards do nothing', async () => {
  const g = await open(1, { top: [0], waste: [13] });   // two aces
  const s0 = await g.state();
  const a = await g.at(0, 0.7), b = await g.at(13, 0.7);
  await g.page.touchscreen.tap(a.x, a.y);
  await g.page.waitForTimeout(700);
  await g.page.touchscreen.tap(a.x, a.y);               // too slow to count as a double tap
  await g.page.waitForTimeout(700);
  await g.page.touchscreen.tap(a.x, a.y);
  await g.page.touchscreen.tap(b.x, b.y);               // quick, but a different card
  await g.page.waitForTimeout(400);
  const S = await g.state();
  assert.equal(S.moves, s0.moves);
  assert.deepEqual(S.f, s0.f);
  await g.ctx.close();
});

test('a double tap still lets a drag work, and a drag right after a tap is a normal drag', async () => {
  const g = await open(1, { top: [0], waste: [1] });
  const s0 = await g.state();
  const a = await g.at(0, 0.7);
  await g.page.touchscreen.tap(a.x, a.y);               // first tap of what could be a double tap
  const f = await g.page.locator('.slot').nth(3).boundingBox();  // drag the ace to the second foundation instead
  await g.page.mouse.move(a.x, a.y);
  await g.page.mouse.down();
  for (let k = 1; k <= 10; k++) await g.page.mouse.move(a.x + (f.x + 20 - a.x) * k / 10, a.y + (f.y + 30 - a.y) * k / 10);
  await g.page.mouse.up();
  await g.page.waitForTimeout(400);
  const S = await g.state();
  assert.deepEqual(S.f[1], [0]);
  assert.equal(S.moves, s0.moves + 1);
  assert.deepEqual(g.errors, []);
  await g.ctx.close();
});

test('double tapping the last cards up finishes the game with auto-complete', async () => {
  const g = await open(1);
  await g.page.evaluate(k => {
    const d = JSON.parse(localStorage.getItem(k)), S = d.S;
    S.t = [[], [], [], [], [], [], []]; S.s = []; S.w = []; S.wf = 0;
    S.f = [0, 1, 2, 3].map(s => [...Array(11).keys()].map(r => s * 13 + r));
    for (let s = 0; s < 4; s++) S.t[s] = [s * 13 + 12, s * 13 + 11];
    S.up = Array(52).fill(true); S.sc = S.f.flat();
    localStorage.setItem(k, JSON.stringify(d));
  }, KEY);
  await g.page.reload();
  await g.page.click('#playBtn');
  await g.page.waitForTimeout(500);
  await g.tap2(11);                                     // queen of spades onto the spades foundation
  await g.page.waitForFunction(() => !document.getElementById('winOv').hidden, null, { timeout: 15000 });
  assert.deepEqual(g.errors, []);
  await g.ctx.close();
});
