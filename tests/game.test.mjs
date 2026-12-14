import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium, devices } from 'playwright';

const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'klondike-swirl-v1';
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

async function open(prefs) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(URL);
  if (prefs) await page.click(prefs);
  await page.click('#playBtn');
  await page.waitForTimeout(1600);
  const state = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
  return { ctx, page, errors, state };
}
const stockSlot = page => page.locator('.slot').first().boundingBox();

async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let k = 1; k <= 10; k++) await page.mouse.move(from.x + (to.x - from.x) * k / 10, from.y + (to.y - from.y) * k / 10);
  await page.mouse.up();
  await page.waitForTimeout(400);
}

test('deals a valid Klondike layout', async () => {
  const { ctx, state, errors } = await open();
  const S = await state();
  assert.deepEqual(S.t.map(c => c.length), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(S.s.length, 24);
  assert.equal(new Set([...S.t.flat(), ...S.s]).size, 52);
  S.t.forEach(col => col.forEach((c, k) => assert.equal(S.up[c], k === col.length - 1)));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('tapping a card does not move it; tapping the deck draws', async () => {
  const { ctx, page, state } = await open('#d1');
  for (const id of await page.$$eval('.card.up', es => es.map(e => e.dataset.c))) {
    const b = await page.locator(`.card[data-c="${id}"]`).boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + 8);
  }
  assert.equal((await state()).moves, 0);
  const s = await stockSlot(page);
  await page.mouse.click(s.x + 10, s.y + 10);
  const S = await state();
  assert.equal(S.w.length, 1);
  assert.equal(S.moves, 1);
  await ctx.close();
});

test('draw 3 keeps only the latest draw fanned after a play', async () => {
  const { ctx, page, state } = await open('#d3');
  await page.evaluate(k => {
    const d = JSON.parse(localStorage.getItem(k)), S = d.S;
    for (const a of [...S.t, S.s, S.w]) { const i = a.indexOf(0); if (i >= 0) a.splice(i, 1); }
    S.w.push(...S.s.splice(-5), 0);           // waste: 5 older cards + ace of spades on top
    S.w.forEach(c => (S.up[c] = true));
    S.wf = 3;
    localStorage.setItem(k, JSON.stringify(d));
  }, KEY);
  await page.reload();
  await page.click('#playBtn');
  await page.waitForTimeout(500);
  const xs = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)).S.w.slice(-3)
    .map(c => Math.round(document.querySelector(`.card[data-c="${c}"]`)._x)), KEY);
  const a = await page.locator('.card[data-c="0"]').boundingBox();
  const f = await page.locator('.slot').nth(2).boundingBox();
  await drag(page, { x: a.x + 20, y: a.y + 30 }, { x: f.x + 20, y: f.y + 30 });
  const S = await state();
  assert.deepEqual(S.f[0], [0]);
  assert.equal(S.wf, 2);
  const [x0, x1, x2] = await xs();
  assert.equal(x0, x1, 'older card stays stacked under the fan');
  assert.ok(x2 > x1, 'remaining card of the draw stays fanned');
  await ctx.close();
});

test('new game asks for confirmation mid-game', async () => {
  const { ctx, page, state } = await open();
  const s = await stockSlot(page);
  await page.mouse.click(s.x + 10, s.y + 10);
  await page.click('#newBtn');
  assert.equal(await page.$eval('#askOv', e => e.hidden), false);
  await page.click('#noBtn');
  assert.equal((await state()).moves, 1);
  await page.click('#newBtn');
  await page.click('#yesBtn');
  assert.equal((await state()).moves, 0);
  await ctx.close();
});

test('auto-completes and shows the win screen', async () => {
  const { ctx, page, errors } = await open();
  await page.evaluate(k => {
    const d = JSON.parse(localStorage.getItem(k)), S = d.S;
    S.t = [[], [], [], [], [], [], []]; S.s = []; S.w = []; S.wf = 0;
    S.f = [0, 1, 2, 3].map(s => [...Array(11).keys()].map(r => s * 13 + r));
    for (let s = 0; s < 4; s++) S.t[s] = [s * 13 + 12, s * 13 + 11];
    S.up = Array(52).fill(true); S.sc = S.f.flat();
    localStorage.setItem(k, JSON.stringify(d));
  }, KEY);
  await page.reload();
  await page.click('#playBtn');
  const q = await page.locator('.card[data-c="11"]').boundingBox();
  const f = await page.locator('.slot').nth(2).boundingBox(); // spades foundation holds A-J
  await drag(page, { x: q.x + 20, y: q.y + 40 }, { x: f.x + 20, y: f.y + 30 });
  await page.waitForFunction(() => !document.getElementById('winOv').hidden, null, { timeout: 15000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Draw 3 is the recommended default for new players', async () => {
  const { ctx, page, state } = await open();
  assert.equal((await state()).draw, 3);
  assert.match(await page.textContent('#d3'), /Recommended/);
  await ctx.close();
});

test('install button appears when the browser offers install and uses its prompt', async () => {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.goto(URL);
  assert.equal(await page.locator('#installBtn').isVisible(), false);
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__prompted = true; };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  assert.equal(await page.locator('#installBtn').isVisible(), true);
  await page.click('#installBtn');
  assert.equal(await page.evaluate(() => window.__prompted), true);
  await page.waitForFunction(() => document.getElementById('installBtn').hidden);
  await ctx.close();
});

test('card sounds decode and play once audio starts', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Watch the page's audio from outside, since the game keeps its code private.
  await page.addInitScript(() => {
    window.__snd = { decoded: 0, failed: 0, played: [] };
    const AC = window.AudioContext;
    window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__snd.ctx = this; } };
    const dec = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (b, ok, err) {
      return dec.call(this, b, d => { window.__snd.decoded++; ok && ok(d); }, e => { window.__snd.failed++; err && err(e); });
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      if (this.buffer && this.buffer.duration !== 1) window.__snd.played.push(this.buffer.duration); // 1 s is the synth noise buffer
      return start.apply(this, a);
    };
  });
  await page.goto(URL);
  await page.click('#playBtn');
  await page.waitForFunction(() => window.__snd.decoded + window.__snd.failed === 7, null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => window.__snd.failed), 0);
  await page.waitForTimeout(1600);
  assert.equal(await page.evaluate(() => window.__snd.ctx.state), 'running');
  const before = await page.evaluate(() => window.__snd.played.length);
  const s = await stockSlot(page);
  await page.mouse.click(s.x + 10, s.y + 10);
  await page.waitForTimeout(200);
  assert.ok(await page.evaluate(() => window.__snd.played.length) > before, 'drawing a card plays a card sound');
  assert.deepEqual(errors, []);
  await ctx.close();
});
