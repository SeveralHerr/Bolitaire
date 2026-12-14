// Phone landscape puts the score boxes and buttons in columns beside the board so the cards
// can use the full height. Portrait and 4:3 keep the rows above and below the board.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'klondike-swirl-v1';
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

const LANDSCAPE = [[667, 375], [740, 360], [800, 375], [844, 390], [915, 412], [932, 430]];
const ROWS = [[390, 844], [360, 780], [768, 1024], [1024, 768], [800, 600], [1280, 800]];

async function open(width, height, saved) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (saved) await page.addInitScript(([k, v]) => { if (!sessionStorage.seeded) { localStorage.setItem(k, v); sessionStorage.seeded = 1; } }, [KEY, JSON.stringify(saved)]);
  await page.goto(URL);
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page, errors };
}
async function play(page) { await page.click('#playBtn'); await page.waitForTimeout(1700); }
const rect = (page, sel) => page.locator(sel).first().evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const cardWidth = page => page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('board')).getPropertyValue('--cw')));
const cardRects = page => page.$$eval('.card', es => es.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; }));
const sideLayout = page => page.evaluate(() => matchMedia('(min-aspect-ratio:5/3) and (max-height:540px)').matches);

// The last column holds `down` face-down cards under a full King-to-Ace run: the longest a column gets.
function tallGame(down) {
  const C = (s, r) => s * 13 + r - 1; // suits: 0 spades, 1 hearts, 2 diamonds, 3 clubs; ranks 1..13
  const run = []; for (let r = 13; r >= 1; r--) run.push(C(r % 2 ? 0 : 1, r));
  const used = new Set(run), rest = [...Array(52).keys()].filter(c => !used.has(c));
  const t = [[], [], [], [], [], [], []];
  for (let i = 0; i < 6; i++) t[i].push(rest.pop());
  t[5].unshift(rest.pop(), rest.pop());
  t[6] = [...rest.splice(0, down), ...run];
  const up = Array(52).fill(false);
  t.forEach(col => { up[col[col.length - 1]] = true; });
  run.forEach(c => { up[c] = true; });
  const s = rest, S = { t, f: [[], [], [], []], s, w: [], up, score: 120, moves: 40, time: 300, won: false, draw: 3, wf: 0, sc: [] };
  return { S, prefs: { music: false, draw: 3 } };
}

for (const [w, h] of LANDSCAPE) {
  test(`phone landscape ${w}x${h}: score boxes left, buttons right, bigger cards`, async () => {
    const { ctx, page, errors } = await open(w, h);
    await play(page);
    assert.ok(await sideLayout(page));
    const board = await rect(page, '#board'), header = await rect(page, 'header'), footer = await rect(page, 'footer');
    assert.ok(header.r <= board.x + 1 && footer.x >= board.r - 1, 'header and footer sit beside the board');
    for (const id of ['#scoreB', '#multB', '#moves', '#time']) {
      const r = await rect(page, id);
      assert.ok(r.x >= 0 && r.y >= 0 && r.r <= w && r.b <= h, `${id} is on screen`);
    }
    for (const id of ['#newBtn', '#undoBtn', '#drawBtn', '#musBtn']) {
      const r = await rect(page, id);
      assert.ok(r.w >= 70 && r.h >= 44, `${id} is a comfortable tap target (${r.w}x${r.h})`);
      assert.ok(r.x >= 0 && r.y >= 0 && r.r <= w && r.b + 5 <= h, `${id} is fully on screen`);
      assert.ok(await page.locator(id).evaluate(e => e.scrollWidth <= e.clientWidth), `${id} label fits`);
    }
    // With the rows above and below, the cards were limited to about 13% of the screen height.
    const cw = await cardWidth(page);
    assert.ok(cw >= h * 0.165, `card width ${cw} at height ${h}`);
    for (const c of await cardRects(page)) assert.ok(c.x >= board.x - 1 && c.r <= board.r + 1 && c.b <= h, 'cards stay on the board');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

for (const [w, h] of ROWS) {
  test(`${w}x${h} keeps the score row above the board and the buttons below`, async () => {
    const { ctx, page } = await open(w, h);
    await play(page);
    assert.equal(await sideLayout(page), false);
    const board = await rect(page, '#board'), header = await rect(page, 'header'), footer = await rect(page, 'footer');
    assert.ok(header.b <= board.y + 1 && footer.y >= board.b - 1);
    assert.ok(Math.abs(header.w - board.w) < 1 && Math.abs(footer.w - board.w) < 1);
    const app = await rect(page, '#app');
    assert.ok(app.w <= 780);
    await ctx.close();
  });
}

for (const [down, step] of [[0, 9], [6, 6]]) {
  test(`a King-to-Ace run over ${down} face-down cards stays on a short landscape screen`, async () => {
    for (const [w, h] of [[800, 375], [667, 375], [740, 360]]) {
      const { ctx, page } = await open(w, h, tallGame(down));
      await play(page);
      const S = await page.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
      assert.equal(S.t[6].length, 13 + down);
      for (const c of await cardRects(page)) assert.ok(c.b <= h + 0.5, `card bottom ${c.b} is on screen at ${w}x${h}`);
      // every face-up card in the run still shows a strip of its corner
      const ys = await page.evaluate(col => col.map(c => document.querySelector(`.card[data-c="${c}"]`).getBoundingClientRect().y), S.t[6]);
      for (let k = down + 1; k < ys.length; k++) assert.ok(ys[k] - ys[k - 1] >= step, `run step ${ys[k] - ys[k - 1]} at ${w}x${h}`);
      await ctx.close();
    }
  });
}

test('turning the phone sideways and back moves the controls and resizes the cards', async () => {
  const { ctx, page } = await open(390, 844);
  await play(page);
  const portrait = await cardWidth(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  assert.ok(await sideLayout(page));
  const sideways = await cardWidth(page);
  assert.ok(sideways > 60, `landscape card width ${sideways}`);
  const board = await rect(page, '#board');
  for (const c of await cardRects(page)) assert.ok(c.x >= board.x - 1 && c.r <= board.r + 1 && c.b <= 390);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  assert.equal(await cardWidth(page), portrait);
  await ctx.close();
});

test('the start, win and no-moves panels fit on a short landscape screen', async () => {
  for (const [w, h] of [[667, 375], [740, 360], [844, 390]]) {
    const { ctx, page } = await open(w, h);
    const inView = async sel => { const r = await rect(page, sel); return r.y >= 0 && r.b <= h && r.x >= 0 && r.r <= w; };
    assert.ok(await inView('#title .panel'), `start panel at ${w}x${h}`);
    for (const id of ['#playBtn', '#d1', '#d3']) assert.ok(await inView(id), `${id} at ${w}x${h}`);
    await play(page);
    await page.evaluate(() => { document.getElementById('winOv').hidden = false; });
    assert.ok(await inView('#winOv .panel') && await inView('#againBtn'), `win panel at ${w}x${h}`);
    // the loss panel with everything it can show: the verdict, the note and all three buttons
    await page.evaluate(() => {
      document.getElementById('winOv').hidden = true;
      document.getElementById('stuckWhy').textContent = 'This deal could have been won.';
      for (const id of ['stuckWhy', 'stuckNote', 'stuckUndo', 'stuckRetry', 'stuckOv']) document.getElementById(id).hidden = false;
    });
    assert.ok(await inView('#stuckOv .panel'), `no-moves panel at ${w}x${h}`);
    for (const id of ['#stuckUndo', '#stuckRetry', '#stuckNew']) assert.ok(await inView(id), `${id} at ${w}x${h}`);
    await ctx.close();
  }
});
