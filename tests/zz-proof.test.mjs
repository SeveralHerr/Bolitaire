// Scratch only: compares the old and new index.html and prints screenshots into the log.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const NEW = pathToFileURL(resolve('index.html')).href, OLD = pathToFileURL(resolve('tests/old.html')).href;
const KEY = 'klondike-swirl-v1';
let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

function tallGame(down) {
  const C = (s, r) => s * 13 + r - 1;
  const run = []; for (let r = 13; r >= 1; r--) run.push(C(r % 2 ? 0 : 1, r));
  const used = new Set(run), rest = [...Array(52).keys()].filter(c => !used.has(c));
  const t = [[], [], [], [], [], [], []];
  for (let i = 0; i < 6; i++) t[i].push(rest.pop());
  t[5].unshift(rest.pop(), rest.pop());
  t[6] = [...rest.splice(0, down), ...run];
  const up = Array(52).fill(false);
  t.forEach(col => { up[col[col.length - 1]] = true; });
  run.forEach(c => { up[c] = true; });
  return { S: { t, f: [[], [], [], []], s: rest, w: [], up, score: 120, moves: 40, time: 300, won: false, draw: 3, wf: 0, sc: [] }, prefs: { music: false, draw: 3 } };
}

async function view(url, w, h, { stage = 'play', saved, bg = true, dsf = 1, motion = 'reduce' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, reducedMotion: motion, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.addInitScript(([k, v]) => {
    let s = 12345; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
    if (v) localStorage.setItem(k, v);
  }, [KEY, saved ? JSON.stringify(saved) : null]);
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  if (!bg) await page.addStyleTag({ content: '#bg{visibility:hidden!important}' });
  if (stage !== 'title') { await page.click('#playBtn'); await page.waitForTimeout(2600); }
  if (stage === 'win') await page.evaluate(() => { document.getElementById('winOv').hidden = false; });
  if (stage === 'stuck') await page.evaluate(() => { document.getElementById('stuckOv').hidden = false; });
  if (stage === 'ask') await page.evaluate(() => { document.getElementById('askOv').hidden = false; });
  await page.waitForTimeout(300);
  await page.evaluate(() => { document.getElementById('time').textContent = '5:00'; });
  return { ctx, page };
}
const dump = page => page.evaluate(() => [...document.querySelectorAll('body *')].map(e => { const r = e.getBoundingClientRect(); return [e.tagName, e.id, e.className, r.x, r.y, r.width, r.height].join(','); }).join('\n'));
const cw = page => page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('board')).getPropertyValue('--cw')));
function emit(name, buf) {
  const b = buf.toString('base64');
  for (let i = 0; i * 6000 < b.length; i++) console.log(`IMG ${name} ${i} ${b.slice(i * 6000, (i + 1) * 6000)}`);
  console.log(`IMGEND ${name}`);
}

const SAME = [[390, 844], [360, 780], [412, 915], [375, 667], [768, 1024], [1024, 768], [800, 600], [1280, 800], [1366, 768], [1920, 1080], [600, 400], [1180, 820]];
const STAGES = ['title', 'play', 'tall', 'win', 'stuck', 'ask'];

test('portrait, 4:3 and other non-target sizes render the same pixels and boxes as before', async () => {
  const out = [];
  for (const [w, h] of SAME) for (const st of STAGES) {
    const opt = { stage: st === 'tall' ? 'play' : st, saved: st === 'tall' ? tallGame(6) : null, bg: false };
    const a = await view(OLD, w, h, opt), b = await view(NEW, w, h, opt);
    const pa = await a.page.screenshot(), pb = await b.page.screenshot();
    const da = await dump(a.page), db = await dump(b.page);
    const same = pa.equals(pb), boxes = da === db;
    out.push(`${w}x${h} ${st}: pixels ${same ? 'SAME' : 'DIFF'}, boxes ${boxes ? 'SAME' : 'DIFF'}`);
    if (!same && st === 'play') { emit(`diff-old-${w}x${h}`, pa); emit(`diff-new-${w}x${h}`, pb); }
    await a.ctx.close(); await b.ctx.close();
  }
  console.log('PROOF\n' + out.join('\n'));
  assert.ok(out.every(l => !l.includes('DIFF')));
});

test('landscape gallery and card sizes', async () => {
  const sizes = [[800, 375], [844, 390], [667, 375], [740, 360], [915, 412], [932, 430], [640, 360]];
  for (const [w, h] of sizes) {
    const a = await view(OLD, w, h), b = await view(NEW, w, h);
    console.log(`CW ${w}x${h} old ${(await cw(a.page)).toFixed(1)} new ${(await cw(b.page)).toFixed(1)}`);
    if (w === 800 || w === 667) emit(`old-${w}x${h}`, await a.page.screenshot({ type: 'jpeg', quality: 70 }));
    emit(`new-${w}x${h}`, await b.page.screenshot({ type: 'jpeg', quality: 70 }));
    await a.ctx.close(); await b.ctx.close();
  }
  for (const [w, h] of [[800, 375], [667, 375]]) for (const down of [0, 6]) {
    const b = await view(NEW, w, h, { saved: tallGame(down) });
    await b.page.evaluate(() => { document.getElementById('stuckOv').hidden = true; });
    emit(`tall${down}-${w}x${h}`, await b.page.screenshot({ type: 'jpeg', quality: 70 }));
    await b.ctx.close();
  }
  for (const st of ['title', 'win', 'stuck', 'ask']) {
    const b = await view(NEW, 740, 360, { stage: st });
    emit(`${st}-740x360`, await b.page.screenshot({ type: 'jpeg', quality: 70 }));
    await b.ctx.close();
  }
  const o = await view(OLD, 740, 360, { stage: 'title' });
  emit('oldtitle-740x360', await o.page.screenshot({ type: 'jpeg', quality: 70 }));
  await o.ctx.close();
  const hd = await view(NEW, 800, 375, { dsf: 2 });
  emit('hd-800x375', await hd.page.screenshot({ type: 'jpeg', quality: 80 }));
  await hd.ctx.close();
});
