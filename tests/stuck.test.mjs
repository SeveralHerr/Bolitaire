// "No moves left" detection: crafted positions, a cross-check against an independent
// exhaustive search on random positions, and the in-game dialog.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium, devices } from 'playwright';

const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'klondike-swirl-v1';
let browser, page;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  page = await (await browser.newContext()).newPage();
  await page.goto(URL);
});
after(async () => { await browser.close(); });

// Card ids: suit*13 + rank-1; suits 0 spades, 1 hearts, 2 diamonds, 3 clubs.
const C = (r, s) => 'SHDC'.indexOf(s) * 13 + ('A23456789TJQK'.indexOf(r));
const cards = str => str.trim().split(/\s+/).filter(Boolean);
// Column spec: "_A♠ _2♠ 9H" — leading underscore means face down. Written as e.g. "_AS 9H".
function pos({ t, f = [], s = '', w = '', draw = 1 }) {
  const up = Array(52).fill(false);
  const col = spec => cards(spec).map(x => { const c = C(x.at(-2), x.at(-1)); up[c] = !x.startsWith('_'); return c; });
  const T = Array.from({ length: 7 }, (_, i) => col(t[i] || ''));
  const F = Array.from({ length: 4 }, (_, i) => col(f[i] || ''));
  const W = col(w); const Sk = cards(s).map(x => C(x[0], x[1]));
  F.flat().forEach(c => (up[c] = true)); W.forEach(c => (up[c] = true));
  const all = [...T.flat(), ...F.flat(), ...W, ...Sk];
  assert.equal(new Set(all).size, all.length, 'duplicate card in test position');
  return { t: T, f: F, s: Sk, w: W, up, draw };
}
const canProgress = st => page.evaluate(s => window.__bolitaire.canProgress(s), st);

// A dead position: all column tops red, aces buried, deck all red non-aces.
const DEAD = ['_AS 9H', '_AH 9D', '_AD 5H', '_AC 5D', '_2S 3H', '_TC 3D', '_5C 4D'];

test('stuck: nothing playable anywhere (Draw 1)', async () => {
  assert.equal(await canProgress(pos({ t: DEAD, s: '4H 6D 8H' })), false);
});

test('not stuck: a playable card deep in the deck is found by cycling (Draw 1)', async () => {
  assert.equal(await canProgress(pos({ t: DEAD, s: '8S 4H 6D 8H' })), true); // 8S drawn last
});

test('not stuck: playable card on top of the waste', async () => {
  assert.equal(await canProgress(pos({ t: DEAD, s: '4H 6D', w: '8H 8S' })), true);
});

test('not stuck: waste card reachable only after turning the waste back over', async () => {
  assert.equal(await canProgress(pos({ t: DEAD, s: '', w: '8S 4H 6D 8H' })), true);
});

test('Draw 3: a card that is always buried mid-group is unreachable, so stuck', async () => {
  // Draw 3 turns s[2], s[1], s[0]; only s[0] ever ends up on top.
  assert.equal(await canProgress(pos({ t: DEAD, s: '4H 8S 6D', draw: 3 })), false);
  assert.equal(await canProgress(pos({ t: DEAD, s: '4H 8S 6D', draw: 1 })), true);
});

test('Draw 3: the top card of a group is reachable', async () => {
  assert.equal(await canProgress(pos({ t: DEAD, s: '8S 4H 6D', draw: 3 })), true);
});

test('Draw 3: a short final group changes which cards come up', async () => {
  // 4 cards: first group is s[3],s[2],s[1] (top s[1]), then s[0] alone.
  assert.equal(await canProgress(pos({ t: DEAD, s: '4H 8S 6D 8H', draw: 3 })), true);
  assert.equal(await canProgress(pos({ t: DEAD, s: '4H 6D 8S 8H', draw: 3 })), false);
});

test('not stuck: a run can move and turn over a face-down card', async () => {
  const t = [...DEAD]; t[6] = '_5C 8C'; // 8C onto 9H or 9D, revealing 5C
  assert.equal(await canProgress(pos({ t, s: '4H 6D 8H' })), true);
});

test('not stuck: a buried run moves as a whole to reveal a card', async () => {
  const t = [...DEAD]; t[6] = '_5C 8C 7D'; // 8C+7D onto 9H
  assert.equal(await canProgress(pos({ t, s: '4H 6D 8H' })), true);
});

test('not stuck: a card can go to a foundation', async () => {
  const t = [...DEAD]; t[1] = '_7S 9D'; // hearts ace is on the foundation instead
  assert.equal(await canProgress(pos({ t, f: ['AH 2H'], s: '4H 6D 8H' })), true); // 3H on top of a column
});

test('not stuck: an ace on top of a column', async () => {
  const t = [...DEAD]; t[3] = '_7S 5D'; t[6] = '_5C AC';
  assert.equal(await canProgress(pos({ t, s: '4H 6D 8H' })), true);
});

test('stuck: moving a card back and forth between columns is not progress', async () => {
  // 8H can shuttle between 9S and 9C forever; nothing else changes.
  const t = ['_AS 9S 8H', '_AH 9C', '_AD 5H', '_AC 5D', '_2S 3H', '_TC 3D', '_5C 4D'];
  assert.equal(await canProgress(pos({ t, s: '4H 6D' })), false);
});

test('not stuck: a shuffle that exposes a foundation card counts', async () => {
  // Move 2C onto 3H, which uncovers 3D for the diamonds foundation.
  const t = ['_AS 3D 2C', '_AH 3H', '_7S 5H', '_AC 5D', '_2S 9H', '_TC 9D', '_5C 4D'];
  assert.equal(await canProgress(pos({ t, f: ['AD 2D'], s: '4H 6D' })), true);
  // Same position with nowhere for 2C to go: stuck.
  t[1] = '_AH 7H';
  assert.equal(await canProgress(pos({ t, f: ['AD 2D'], s: '4H 6D' })), false);
});

test('not stuck: taking a card off a foundation can open a deck play', async () => {
  // 5S comes down onto 6D, then 4H from the deck goes on it. Nothing else can move.
  const t = ['_AH 9H', '_2H 9D', '_AD 5D', '_AC 3H', '_2D 3D', '_TC 4D', '_8C 6D'];
  assert.equal(await canProgress(pos({ t, f: ['AS 2S 3S 4S 5S'], s: '4H' })), true);
  // With 7C in place of 6D, 5S has nowhere to go: stuck.
  t[6] = '_8C 7C';
  assert.equal(await canProgress(pos({ t, f: ['AS 2S 3S 4S 5S'], s: '4H' })), false);
});

test('won or nearly won positions are never stuck', async () => {
  const f = [0, 1, 2, 3].map(s => [...Array(12).keys()].map(r => s * 13 + r));
  const up = Array(52).fill(true);
  const st = { t: [[12], [25], [38], [51], [], [], []], f, s: [], w: [], up, draw: 3 };
  assert.equal(await canProgress(st), true);
});

// ---- Cross-check against an independent, move-by-move exhaustive search ----

const suit = c => Math.floor(c / 13), rank = c => c % 13 + 1, red = c => suit(c) === 1 || suit(c) === 2;
function reference(st) {
  const tab0 = new Set(st.t.flat()), deck0 = new Set([...st.s, ...st.w]);
  const clone = x => JSON.parse(JSON.stringify(x));
  const key = x => JSON.stringify([x.t.map(c => c.map(k => (x.up[k] ? k : -1 - k))), x.f, x.s, x.w]);
  const fOK = (x, c, i) => { const f = x.f[i]; return f.length ? suit(f.at(-1)) === suit(c) && rank(c) === rank(f.at(-1)) + 1 : rank(c) === 1; };
  const tOK = (x, c, i) => { const t = x.t[i]; return t.length ? x.up[t.at(-1)] && red(t.at(-1)) !== red(c) && rank(c) === rank(t.at(-1)) - 1 : rank(c) === 13; };
  function* moves(x) {
    // every legal move in the game, with what it achieves
    if (x.w.length) { const c = x.w.at(-1);
      for (let i = 0; i < 4; i++) if (fOK(x, c, i)) yield { progress: true };
      for (let i = 0; i < 7; i++) if (tOK(x, c, i)) yield { progress: deck0.has(c) }; }
    for (let i = 0; i < 7; i++) { const t = x.t[i];
      for (let k = 0; k < t.length; k++) { if (!x.up[t[k]]) continue;
        if (k === t.length - 1) for (let j = 0; j < 4; j++) if (fOK(x, t[k], j)) {
          const y = clone(x); y.f[j].push(y.t[i].pop());
          const flips = y.t[i].length && !y.up[y.t[i].at(-1)];
          yield { progress: tab0.has(t[k]) || flips, y }; }
        for (let j = 0; j < 7; j++) if (j !== i && tOK(x, t[k], j)) {
          const y = clone(x); y.t[j].push(...y.t[i].splice(k));
          yield { progress: k > 0 && !x.up[t[k - 1]], y }; } } }
    for (let i = 0; i < 4; i++) if (x.f[i].length) for (let j = 0; j < 7; j++) if (tOK(x, x.f[i].at(-1), j)) {
      const y = clone(x); y.t[j].push(y.f[i].pop()); yield { progress: false, y }; }
    if (x.s.length || x.w.length) { const y = clone(x);
      if (y.s.length) for (let n = 0; n < (st.draw === 3 ? 3 : 1) && y.s.length; n++) { const c = y.s.pop(); y.up[c] = true; y.w.push(c); }
      else { y.s = y.w.reverse(); y.w = []; y.s.forEach(c => (y.up[c] = false)); }
      yield { progress: false, y }; }
  }
  const seen = new Set([key(st)]), queue = [clone(st)];
  while (queue.length) {
    const x = queue.shift();
    for (const m of moves(x)) {
      if (m.progress) return true;
      if (m.y && !seen.has(key(m.y))) { seen.add(key(m.y)); queue.push(m.y); }
    }
  }
  return false;
}

// Random positions reached by random play from random deals (seeded, so failures reproduce).
function randomPositions(count, seed) {
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const out = [];
  while (out.length < count) {
    const draw = rnd() < 0.5 ? 1 : 3;
    const d = [...Array(52).keys()]; for (let i = 51; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    const x = { t: [[], [], [], [], [], [], []], f: [[], [], [], []], s: [], w: [], up: Array(52).fill(false), draw };
    for (let i = 0; i < 7; i++) for (let j = 0; j <= i; j++) { const c = d.pop(); x.t[i].push(c); x.up[c] = j === i; }
    x.s = d;
    const steps = Math.floor(rnd() * 160);
    for (let n = 0; n < steps; n++) {
      const opts = [];
      if (x.w.length) { const c = x.w.at(-1);
        x.f.forEach((f, i) => { if (f.length ? suit(f.at(-1)) === suit(c) && rank(c) === rank(f.at(-1)) + 1 : rank(c) === 1) opts.push(() => x.f[i].push(x.w.pop())); });
        x.t.forEach((t, i) => { if (t.length ? x.up[t.at(-1)] && red(t.at(-1)) !== red(c) && rank(c) === rank(t.at(-1)) - 1 : rank(c) === 13) opts.push(() => x.t[i].push(x.w.pop())); }); }
      x.t.forEach((t, i) => t.forEach((c, k) => { if (!x.up[c]) return;
        if (k === t.length - 1) x.f.forEach((f, j) => { if (f.length ? suit(f.at(-1)) === suit(c) && rank(c) === rank(f.at(-1)) + 1 : rank(c) === 1) opts.push(() => x.f[j].push(x.t[i].pop())); });
        x.t.forEach((u, j) => { if (j !== i && (u.length ? x.up[u.at(-1)] && red(u.at(-1)) !== red(c) && rank(c) === rank(u.at(-1)) - 1 : rank(c) === 13)) opts.push(() => x.t[j].push(...x.t[i].splice(k))); }); }));
      const drawIt = () => { if (x.s.length) for (let k = 0; k < draw && x.s.length; k++) { const c = x.s.pop(); x.up[c] = true; x.w.push(c); } else { x.s = x.w.reverse(); x.w = []; x.s.forEach(c => (x.up[c] = false)); } };
      if (opts.length && rnd() < 0.6) opts[Math.floor(rnd() * opts.length)](); else if (x.s.length || x.w.length) drawIt(); else if (opts.length) opts[0](); else break;
      x.t.forEach(t => { if (t.length && !x.up[t.at(-1)]) x.up[t.at(-1)] = true; });
    }
    if (x.f.every(f => f.length === 13)) continue;
    out.push(JSON.parse(JSON.stringify(x)));
  }
  return out;
}

test('agrees with an independent exhaustive search on 400 random positions', { timeout: 300000 }, async () => {
  const states = randomPositions(400, 20261214);
  const got = await page.evaluate(list => list.map(s => { const t = performance.now(); const v = window.__bolitaire.canProgress(s); return [v, performance.now() - t]; }), states);
  let stuck = 0, slowest = 0;
  states.forEach((s, i) => {
    const want = reference(s);
    assert.equal(got[i][0], want, `position ${i} (draw ${s.draw}): game says ${got[i][0]}, reference says ${want}\n${JSON.stringify(s)}`);
    if (!want) stuck++;
    slowest = Math.max(slowest, got[i][1]);
  });
  console.log(`# ${stuck} stuck and ${states.length - stuck} live positions; slowest check ${slowest.toFixed(1)} ms`);
  assert.ok(stuck >= 10, 'sample should include stuck positions');
  assert.ok(states.length - stuck >= 10, 'sample should include live positions');
  assert.ok(slowest < 500, `check took ${slowest} ms`);
});

// ---- The dialog in the game ----

async function openWith(state) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  await p.goto(URL);
  await p.evaluate(([k, S]) => localStorage.setItem(k, JSON.stringify({ S, prefs: { music: true, draw: S.draw } })), [KEY, state]);
  await p.reload();
  await p.click('#playBtn');
  return { ctx, p };
}
const full = st => Object.assign(st, { wf: 0, sc: st.f.flat(), score: 50, moves: 3, time: 30, won: false });

test('dialog: appears when the last useful move is made, and Undo takes it back', async () => {
  const st = full(pos({ t: DEAD, s: '4H 6D 8H 8S' })); // 8S is drawn first and fits on 9H
  const { ctx, p } = await openWith(st);
  await p.waitForTimeout(600);
  assert.equal(await p.locator('#stuckOv').isVisible(), false);
  const deck = await p.locator('.slot').first().boundingBox();
  await p.mouse.click(deck.x + 10, deck.y + 10);
  await p.waitForTimeout(500); // let 8S finish sliding onto the waste
  const a = await p.locator(`.card[data-c="${C('8', 'S')}"]`).boundingBox();
  const b = await p.locator(`.card[data-c="${C('9', 'H')}"]`).boundingBox();
  await p.mouse.move(a.x + 20, a.y + 20); await p.mouse.down();
  for (let k = 1; k <= 10; k++) await p.mouse.move(a.x + 20 + (b.x - a.x) * k / 10, a.y + 20 + (b.y + 25 - a.y) * k / 10);
  await p.mouse.up();
  const moved = await p.evaluate(k => JSON.parse(localStorage.getItem(k)).S.t[0].at(-1), KEY);
  assert.equal(moved, C('8', 'S'), '8S landed on 9H');
  await p.waitForSelector('#stuckOv:not([hidden])', { timeout: 5000 });
  assert.equal(await p.locator('#stuckUndo').isVisible(), true);
  await p.click('#stuckUndo');
  assert.equal(await p.locator('#stuckOv').isVisible(), false);
  const S = await p.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
  assert.equal(S.w.at(-1), C('8', 'S'), 'undo puts 8S back on the waste');
  await ctx.close();
});

test('dialog: shows for a stuck saved game, New game deals again, and dismissing keeps it closed', async () => {
  const { ctx, p } = await openWith(full(pos({ t: DEAD, s: '4H 6D 8H' })));
  await p.waitForSelector('#stuckOv:not([hidden])');
  assert.equal(await p.locator('#stuckUndo').isVisible(), false, 'no history to undo');
  await p.mouse.click(5, 5); // tap outside
  assert.equal(await p.locator('#stuckOv').isVisible(), false);
  const deck = await p.locator('.slot').first().boundingBox();
  await p.mouse.click(deck.x + 10, deck.y + 10);
  await p.waitForTimeout(300);
  assert.equal(await p.locator('#stuckOv').isVisible(), false, 'stays closed after dismissing');
  await p.click('#newBtn'); await p.click('#yesBtn');
  await p.waitForTimeout(500);
  const S = await p.evaluate(k => JSON.parse(localStorage.getItem(k)).S, KEY);
  assert.equal(S.moves, 0); assert.equal(S.s.length, 24);
  await ctx.close();
});

test('dialog: never appears during a normal fresh deal check or auto-complete', async () => {
  const f = [0, 1, 2, 3].map(s => [...Array(11).keys()].map(r => s * 13 + r));
  const t = [[], [], [], [], [], [], []]; for (let s = 0; s < 4; s++) t[s] = [s * 13 + 12, s * 13 + 11];
  const { ctx, p } = await openWith({ t, f, s: [], w: [], wf: 0, up: Array(52).fill(true), sc: f.flat(), draw: 3, score: 0, moves: 5, time: 9, won: false });
  const q = await p.locator('.card[data-c="11"]').boundingBox(), fd = await p.locator('.slot').nth(2).boundingBox();
  await p.mouse.move(q.x + 20, q.y + 40); await p.mouse.down();
  for (let k = 1; k <= 10; k++) await p.mouse.move(q.x + 20 + (fd.x - q.x) * k / 10, q.y + 40 + (fd.y + 30 - q.y) * k / 10);
  await p.mouse.up();
  await p.waitForFunction(() => !document.getElementById('winOv').hidden, null, { timeout: 15000 });
  assert.equal(await p.locator('#stuckOv').isVisible(), false);
  await ctx.close();
});
