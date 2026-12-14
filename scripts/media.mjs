// Regenerates the README screenshots and GIFs in docs/. Needs ffmpeg on PATH.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'klondike-swirl-v1';
const VIEW = { width: 960, height: 720 }; // 4:3 landscape

// A staged mid-game board, so the media shows real play.
function midGame() {
  const f = [[0, 1, 2], [13, 14], [26], []];
  const runs = [[25, 50, 36, 9], [21, 46], [12, 24], [33], [43, 16], [11], [29]];
  const waste = [7, 45, 15];
  const used = new Set([...f.flat(), ...runs.flat(), ...waste]);
  const rest = [...Array(52).keys()].filter(c => !used.has(c));
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  const up = Array(52).fill(false);
  const t = runs.map((run, i) => { run.forEach(c => (up[c] = true)); return [...rest.splice(0, i), ...run]; });
  [...f.flat(), ...waste].forEach(c => (up[c] = true));
  return { t, f, s: rest, w: waste, wf: 3, up, sc: f.flat(), draw: 3, score: 185, moves: 42, time: 194, won: false };
}
function nearWin() {
  const f = [0, 1, 2, 3].map(s => [...Array(11).keys()].map(r => s * 13 + r));
  const t = [[], [], [], [], [], [], []];
  for (let s = 0; s < 4; s++) t[s] = [s * 13 + 12, s * 13 + 11];
  return { t, f, s: [], w: [], wf: 0, up: Array(52).fill(true), sc: f.flat(), draw: 3, score: 1240, moves: 131, time: 402, won: false };
}

const browser = await chromium.launch();
const tmp = await mkdtemp(join(tmpdir(), 'bolitaire-media-'));

async function page({ state, scale = 2, video = false }) {
  const ctx = await browser.newContext({
    viewport: VIEW, deviceScaleFactor: video ? 1 : scale, hasTouch: false,
    ...(video ? { recordVideo: { dir: tmp, size: VIEW } } : {}),
  });
  const p = await ctx.newPage();
  const t0 = Date.now();
  await p.goto(URL);
  if (state) {
    await p.evaluate(([k, S]) => localStorage.setItem(k, JSON.stringify({ S, prefs: { music: true, draw: S.draw } })), [KEY, state]);
    await p.reload();
  }
  await p.waitForTimeout(1200); // fonts
  return { ctx, p, t0 };
}
const box = async (p, sel) => { const b = await p.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + Math.min(24, b.height / 2) }; };
async function drag(p, from, to) {
  await p.mouse.move(from.x, from.y); await p.mouse.down();
  for (let k = 1; k <= 18; k++) { await p.mouse.move(from.x + (to.x - from.x) * k / 18, from.y + (to.y - from.y) * k / 18); await p.waitForTimeout(16); }
  await p.mouse.up();
}
async function gif(ctx, p, name, start) {
  const dur = (Date.now() - start) / 1000;
  await ctx.close();
  const webm = join(tmp, (await readdir(tmp)).find(f => f.endsWith('.webm')));
  const ss = ((start - p._t0) / 1000).toFixed(2);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', ss, '-t', dur.toFixed(2), '-i', webm,
    '-vf', 'fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=48:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    `docs/${name}`]);
  await rm(webm);
  console.log(`docs/${name}`);
}

// Screenshots
{
  const { ctx, p } = await page({});
  await p.screenshot({ path: 'docs/title.png' }); console.log('docs/title.png');
  await ctx.close();
}
{
  const { ctx, p } = await page({ state: midGame() });
  await p.click('#playBtn'); await p.waitForTimeout(600);
  await p.screenshot({ path: 'docs/game.png' }); console.log('docs/game.png');
  await ctx.close();
}

// Gameplay GIF: stack drag, two foundation plays building a streak, a draw.
{
  const { ctx, p, t0 } = await page({ state: midGame(), video: true }); p._t0 = t0;
  await p.click('#playBtn'); await p.waitForTimeout(500);
  const start = Date.now();
  await p.waitForTimeout(400);
  await drag(p, await box(p, '.card[data-c="36"]'), await box(p, '.card[data-c="11"]')); await p.waitForTimeout(700);
  await drag(p, await box(p, '.card[data-c="15"]'), await box(p, '.slot >> nth=3')); await p.waitForTimeout(600);
  await drag(p, await box(p, '.card[data-c="16"]'), await box(p, '.slot >> nth=3')); await p.waitForTimeout(900);
  const s = await box(p, '.slot >> nth=0'); await p.mouse.click(s.x, s.y); await p.waitForTimeout(1200);
  await gif(ctx, p, 'gameplay.gif', start);
}

// Win GIF: last move, auto-complete, bouncing cards, win screen.
{
  const { ctx, p, t0 } = await page({ state: nearWin(), video: true }); p._t0 = t0;
  await p.click('#playBtn'); await p.waitForTimeout(500);
  const start = Date.now();
  await drag(p, await box(p, '.card[data-c="11"]'), await box(p, '.slot >> nth=2'));
  await p.waitForFunction(() => !document.getElementById('winOv').hidden, null, { timeout: 20000 });
  await p.waitForTimeout(1500);
  await gif(ctx, p, 'win.gif', start);
}

await browser.close();
await rm(tmp, { recursive: true, force: true });
