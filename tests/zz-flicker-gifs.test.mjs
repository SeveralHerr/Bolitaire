// Scratch: records before/after frames of the Draw 3 flicker, printed to the log as base64.
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const KEY = 'klondike-swirl-v1', K = 4; // K: slow motion factor (timers and animations together)

// The README's staged mid-game board, with the ace of clubs (39) third from the top of the stock,
// so a draw lands it on top of the fan, where it can't go onto any column.
function midGame() {
  const f = [[0, 1, 2], [13, 14], [26], []];
  const runs = [[25, 50, 36, 9], [21, 46], [12, 24], [33], [43, 16], [11], [29]];
  const waste = [];
  const used = new Set([...f.flat(), ...runs.flat(), ...waste]);
  const rest = [...Array(52).keys()].filter(c => !used.has(c));
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  const up = Array(52).fill(false);
  const t = runs.map((run, i) => { run.forEach(c => (up[c] = true)); return [...rest.splice(0, i), ...run]; });
  [...f.flat(), ...waste].forEach(c => (up[c] = true));
  const at = rest.length - 3, col = t.find(c => c.includes(39));
  if (col) { const k = col.indexOf(39); col[k] = rest[at]; rest[at] = 39; } else { const i = rest.indexOf(39); [rest[i], rest[at]] = [rest[at], rest[i]]; }
  return { t, f, s: rest, w: waste, wf: 0, up, sc: f.flat(), draw: 3, score: 185, moves: 42, time: 194, won: false };
}

async function clip(b, file, name, act, top) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5 });
  // Slow motion: the game's timers and the card moves both run K times slower, so they keep in step.
  await ctx.addInitScript(K => {
    const st = window.setTimeout; window.setTimeout = (f, d, ...a) => st(f, (d || 0) * K, ...a);
    addEventListener('DOMContentLoaded', () => { const e = document.createElement('style'); e.textContent = `.card{transition-duration:${0.28 * K}s!important}`; document.head.appendChild(e); });
  }, K);
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(resolve(file)).href);
  await p.evaluate(([k, S]) => localStorage.setItem(k, JSON.stringify({ S, prefs: { music: false, mv: 0, sv: 0, draw: 3 } })), [KEY, midGame()]);
  await p.reload(); await p.evaluate(() => document.fonts.ready);
  await p.click('#playBtn'); await p.waitForTimeout(800 * K);
  const bb = await p.locator('#board').boundingBox();
  const region = { x: bb.x, y: bb.y, width: bb.width, height: top ? await p.evaluate(() => document.querySelector('.slot').offsetHeight + 16) : Math.min(bb.height, 330) };
  const frames = []; let on = true; const t0 = Date.now();
  const loop = (async () => { while (on) { const t = Date.now(); frames.push({ t: t - t0, b: (await p.screenshot({ clip: region, type: 'jpeg', quality: 70 })).toString('base64') }); const w = 66 - (Date.now() - t); if (w > 0) await new Promise(r => setTimeout(r, w)); } })();
  const card = async (c, fx = .5, fy = .5) => p.evaluate(([c, fx, fy]) => { const e = document.querySelector(`.card[data-c="${c}"]`), r = document.getElementById('board').getBoundingClientRect(); return { x: r.left + e._x + e.offsetWidth * fx, y: r.top + e._y + e.offsetHeight * fy }; }, [c, fx, fy]);
  const stock = async () => { const r = await p.locator('.slot').first().boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  await act({ p, card, stock });
  on = false; await loop;
  for (const f of frames) console.log(`FRAME ${name} ${f.t} ${f.b}`);
  await ctx.close();
}

// Two quick taps on the stock: the second lands while the first three cards are still flying.
const quick = async ({ p, stock }) => {
  const s = await stock();
  await p.waitForTimeout(600);
  await p.mouse.click(s.x, s.y); await p.waitForTimeout(50 * K); await p.mouse.click(s.x, s.y);
  await p.waitForTimeout(500 * K);
};
// Draw, then pick up the top card right away, hold it over the columns, and let go where it can't go.
const dragIt = async ({ p, card, stock }) => {
  const s = await stock();
  await p.waitForTimeout(500);
  await p.mouse.click(s.x, s.y); await p.waitForTimeout(120 * K);
  const a = await card(39, .85), c5 = await card(11, .5, .5), c6 = await card(29, .5, .2);
  const b = { x: (c5.x + c6.x) / 2, y: c6.y };
  await p.mouse.move(a.x, a.y); await p.mouse.down();
  for (let k = 1; k <= 8; k++) { await p.mouse.move(a.x + (b.x - a.x) * k / 8, a.y + (b.y - a.y) * k / 8); await p.waitForTimeout(15 * K); }
  await p.waitForTimeout(500 * K);
  await p.mouse.up(); await p.waitForTimeout(500 * K);
};

test('flicker gifs', { timeout: 600000 }, async () => {
  const b = await chromium.launch();
  for (const [file, tag] of [['index-old.html', 'before'], ['index.html', 'after']]) {
    await clip(b, file, `drag-${tag}`, dragIt);
  }
  await b.close();
});
