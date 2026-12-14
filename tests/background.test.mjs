// The swirling WebGL background: that it draws, how smoothly, and what it costs.
// Prints timings for a phone and a tablet with the CPU slowed 4x, like a mid-range Android device.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium, devices } from 'playwright';

const URL = pathToFileURL(resolve('index.html')).href;
let browser;

before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  });
});
after(async () => { await browser.close(); });

// Records every background draw and every animation frame.
function hook() {
  window.__bg = { draws: [], frames: [], gl: null };
  const draw = WebGLRenderingContext.prototype.drawArrays;
  WebGLRenderingContext.prototype.drawArrays = function (...a) {
    window.__bg.gl = this; window.__bg.draws.push(performance.now()); return draw.apply(this, a);
  };
  const tick = t => { window.__bg.frames.push(t); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

async function open(device, { reduced = false } = {}) {
  const ctx = await browser.newContext({ ...devices[device], reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(hook);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(URL);
  await page.click('#playBtn');
  await page.waitForTimeout(1500);
  return { ctx, page, errors };
}

const run = (page, code) => page.addScriptTag({ content: code });

const gaps = ts => ts.slice(1).map((t, i) => t - ts[i]);
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; };
const r1 = x => Math.round(x * 10) / 10;

// Measures one window of play: background updates, frame pacing and main-thread work.
async function measure(page, ms = 3000) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Performance.enable');
  const get = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const t0 = await page.evaluate(() => performance.now());
  const m0 = await get();
  await page.waitForTimeout(ms);
  const m1 = await get();
  const t1 = await page.evaluate(() => performance.now());
  const { draws, frames } = await page.evaluate(() => window.__bg);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const sec = (t1 - t0) / 1000;
  const d = draws.filter(t => t >= t0 && t <= t1), f = frames.filter(t => t >= t0 && t <= t1);
  const dg = gaps(d), fg = gaps(f);
  const mean = dg.reduce((a, b) => a + b, 0) / (dg.length || 1);
  const sd = Math.sqrt(dg.reduce((a, b) => a + (b - mean) ** 2, 0) / (dg.length || 1));
  const per = k => r1(((m1[k] ?? 0) - (m0[k] ?? 0)) / sec);
  return {
    bgUpdatesPerSec: r1(d.length / sec),
    bgGapMedianMs: r1(pct(dg, .5)), bgGapP95Ms: r1(pct(dg, .95)), bgGapSdMs: r1(sd),
    framesPerSec: r1(f.length / sec), frameGapP95Ms: r1(pct(fg, .95)), framesOver25ms: fg.filter(g => g > 25).length,
    bgPerFrame: r1(d.length / (f.length || 1)),
    mainThreadMsPerSec: r1(((m1.TaskDuration ?? 0) - (m0.TaskDuration ?? 0)) * 1000 / sec),
    scriptMsPerSec: r1(((m1.ScriptDuration ?? 0) - (m0.ScriptDuration ?? 0)) * 1000 / sec),
    styleMsPerSec: r1(((m1.RecalcStyleDuration ?? 0) - (m0.RecalcStyleDuration ?? 0)) * 1000 / sec),
    layoutsPerSec: per('LayoutCount'), styleRecalcsPerSec: per('RecalcStyleCount'),
  };
}

// Draws the background at a fixed time and hashes the pixels, so two versions can be compared.
const lookPrint = page => page.evaluate(async () => {
  const gl = window.__bg.gl; if (!gl) return null;
  const pr = gl.getParameter(gl.CURRENT_PROGRAM), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  gl.uniform1f(gl.getUniformLocation(pr, 't'), 37.5);
  gl.uniform2f(gl.getUniformLocation(pr, 'res'), w, h);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', px))].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${w}x${h} ${hex.slice(0, 16)}`;
});

for (const device of ['iPhone 13', 'Galaxy Tab S9 landscape']) {
  test(`background draws and animates on ${device}`, async t => {
    const { ctx, page, errors } = await open(device);
    if (!await page.evaluate(() => window.__bg.gl)) { await ctx.close(); return t.skip('no WebGL in this browser'); }
    const stats = await measure(page);
    console.log(`[bg] ${device} idle`, JSON.stringify(stats));
    // Without the background on screen, to see what the rest of the page costs.
    await page.evaluate(() => { document.getElementById('bg').style.visibility = 'hidden'; });
    console.log(`[bg] ${device} no-bg`, JSON.stringify(await measure(page)));
    await page.evaluate(() => { document.getElementById('bg').style.visibility = ''; });
    console.log(`[bg] ${device} look`, await lookPrint(page));
    assert.ok(stats.bgUpdatesPerSec > 5, 'background is animating');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('the background redraws on every frame and backs off when frames run late', async t => {
  const { ctx, page, errors } = await open('iPhone 13');
  if (!await page.evaluate(() => window.__bg.gl)) { await ctx.close(); return t.skip('no WebGL in this browser'); }
  const ratio = async ms => {
    const [d0, f0] = await page.evaluate(() => [window.__bg.draws.length, window.__bg.frames.length]);
    await page.waitForTimeout(ms);
    const [d1, f1] = await page.evaluate(() => [window.__bg.draws.length, window.__bg.frames.length]);
    return (d1 - d0) / Math.max(1, f1 - f0);
  };
  const smooth = await ratio(1500);
  assert.ok(smooth >= .7, `drew on ${smooth} of frames, not nearly all`);
  // Make every frame take about 35 ms, like a device that cannot keep up.
  await run(page, `window.__slow=true;(function s(){if(!window.__slow)return;const e=performance.now()+25;while(performance.now()<e);requestAnimationFrame(s)})()`);
  await page.waitForTimeout(3000);
  const d0 = await page.evaluate(() => window.__bg.draws.length);
  await page.waitForTimeout(2000);
  const slow = (await page.evaluate(() => window.__bg.draws.length) - d0) / 2;
  assert.ok(slow <= 27, `still drew ${slow} times a second on slow frames`);
  await run(page, `window.__slow=false`);
  await page.waitForTimeout(3500);
  const back = await ratio(1500);
  assert.ok(back >= .7, `drew on ${back} of frames after catching up`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('with reduced motion the background draws once and holds still', async t => {
  const { ctx, page, errors } = await open('iPhone 13', { reduced: true });
  if (!await page.evaluate(() => window.__bg.gl)) { await ctx.close(); return t.skip('no WebGL in this browser'); }
  await page.waitForTimeout(1000);
  assert.equal(await page.evaluate(() => window.__bg.draws.length), 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the background redraws straight after a resize', async t => {
  const { ctx, page } = await open('iPhone 13', { reduced: true });
  if (!await page.evaluate(() => window.__bg.gl)) { await ctx.close(); return t.skip('no WebGL in this browser'); }
  await page.setViewportSize({ width: 600, height: 400 });
  await page.waitForTimeout(300);
  const { n, w, h } = await page.evaluate(() => ({ n: window.__bg.draws.length, w: document.getElementById('bg').width, h: document.getElementById('bg').height }));
  assert.equal(n, 2);
  assert.deepEqual([w, h], [120, 80]);
  await ctx.close();
});

test('the streak bar shrinks with a transform and empties when the streak runs out', async () => {
  const { ctx, page } = await open('iPhone 13');
  // Four queens and kings left: one drag to a foundation, then the game finishes itself in a streak.
  await page.evaluate(k => {
    const d = JSON.parse(localStorage.getItem(k)), S = d.S;
    S.t = [[], [], [], [], [], [], []]; S.s = []; S.w = []; S.wf = 0;
    S.f = [0, 1, 2, 3].map(s => [...Array(11).keys()].map(r => s * 13 + r));
    for (let s = 0; s < 4; s++) S.t[s] = [s * 13 + 12, s * 13 + 11];
    S.up = Array(52).fill(true); S.sc = S.f.flat();
    localStorage.setItem(k, JSON.stringify(d));
  }, 'klondike-swirl-v1');
  await page.reload();
  await page.click('#playBtn');
  const q = await page.locator('.card[data-c="11"]').boundingBox();
  const f = await page.locator('.slot').nth(2).boundingBox();
  await page.mouse.move(q.x + 20, q.y + 40); await page.mouse.down();
  for (let k = 1; k <= 10; k++) await page.mouse.move(q.x + 20 + (f.x - q.x) * k / 10, q.y + 40 + (f.y - 10 - q.y) * k / 10);
  await page.mouse.up();
  await page.waitForFunction(() => /^x([2-9]|10)$/.test(document.getElementById('mult').textContent), null, { timeout: 10000 });
  const bar = () => page.evaluate(() => { const b = document.getElementById('multBar'); return { tf: b.style.transform, w: b.style.width }; });
  const live = await bar();
  const k = Number(live.tf.match(/scaleX\(([\d.]+)\)/)?.[1]);
  assert.ok(k > 0 && k <= 1, `bar at ${live.tf}`);
  assert.equal(live.w, '', 'the bar does not animate its width');
  await page.waitForFunction(() => document.getElementById('mult').textContent === 'x1', null, { timeout: 12000 });
  await page.waitForTimeout(100);
  assert.deepEqual(await bar(), { tf: 'scaleX(0)', w: '' });
  await ctx.close();
});
