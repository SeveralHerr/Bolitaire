// Regenerates the README screenshots and GIFs in docs/. Needs ffmpeg on PATH.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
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
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const tmp = await mkdtemp(join(tmpdir(), 'bolitaire-media-'));

async function page({ state, scale = 2 }) {
  const ctx = await browser.newContext({
    viewport: VIEW, deviceScaleFactor: scale,
  });
  const p = await ctx.newPage();
  await p.goto(URL);
  if (state) {
    await p.evaluate(([k, S]) => localStorage.setItem(k, JSON.stringify({ S, prefs: { music: true, draw: S.draw } })), [KEY, state]);
    await p.reload();
  }
  await p.waitForTimeout(1200); // fonts
  return { ctx, p };
}
const box = async (p, sel) => { const b = await p.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + Math.min(24, b.height / 2) }; };
async function drag(p, from, to) {
  await p.mouse.move(from.x, from.y); await p.mouse.down();
  for (let k = 1; k <= 18; k++) { await p.mouse.move(from.x + (to.x - from.x) * k / 18, from.y + (to.y - from.y) * k / 18); await p.waitForTimeout(16); }
  await p.mouse.up();
}
// Records sharp frames with back-to-back screenshots while `act` runs,
// then encodes docs/<name>.mp4 and a full-colour docs/<name>.gif.
async function record(p, name, act) {
  const frames = []; let on = true;
  const loop = (async () => { while (on) frames.push({ t: Date.now(), buf: await p.screenshot() }); })();
  await act(); on = false; await loop;
  const dir = join(tmp, name); await mkdir(dir);
  let list = '';
  for (let i = 0; i < frames.length; i++) {
    const f = join(dir, `${String(i).padStart(4, '0')}.png`);
    await writeFile(f, frames[i].buf);
    const d = ((frames[i + 1]?.t ?? frames[i].t + 100) - frames[i].t) / 1000;
    list += `file '${f}'\nduration ${d.toFixed(3)}\n`;
  }
  list += `file '${join(dir, `${String(frames.length - 1).padStart(4, '0')}.png`)}'\n`;
  await writeFile(join(dir, 'list.txt'), list);
  const ff = args => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
  ff(['-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-vf', 'fps=30,format=yuv420p',
    '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', `docs/${name}.mp4`]);
  ff(['-i', `docs/${name}.mp4`, '-vf',
    'fps=12,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    `docs/${name}.gif`]);
  console.log(`docs/${name}.mp4 docs/${name}.gif (${frames.length} frames)`);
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

// Gameplay clip: stack drag, two foundation plays building a streak, a draw.
{
  const { ctx, p } = await page({ state: midGame(), scale: 1 });
  await p.click('#playBtn'); await p.waitForTimeout(500);
  await record(p, 'gameplay', async () => {
    await p.waitForTimeout(400);
    await drag(p, await box(p, '.card[data-c="36"]'), await box(p, '.card[data-c="11"]')); await p.waitForTimeout(700);
    await drag(p, await box(p, '.card[data-c="15"]'), await box(p, '.slot >> nth=3')); await p.waitForTimeout(600);
    await drag(p, await box(p, '.card[data-c="16"]'), await box(p, '.slot >> nth=3')); await p.waitForTimeout(900);
    const s = await box(p, '.slot >> nth=0'); await p.mouse.click(s.x, s.y); await p.waitForTimeout(1200);
  });
  await ctx.close();
}

await browser.close();
await rm(tmp, { recursive: true, force: true });
