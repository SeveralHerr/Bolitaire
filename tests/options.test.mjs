// The Options panel: music and sound volume sliders (saved between visits) and a full screen button.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'klondike-swirl-v1';
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--autoplay-policy=no-user-gesture-required'] }); });
after(async () => { await browser.close(); });

// The game's first three gain nodes are the master, music and effects levels.
const spyGains = () => {
  const orig = BaseAudioContext.prototype.createGain; window.__gains = [];
  BaseAudioContext.prototype.createGain = function () { const g = orig.call(this); if (window.__gains.length < 3) window.__gains.push(g); return g; };
};

async function open({ width = 390, height = 844, saved } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(spyGains);
  if (saved) await page.addInitScript(([k, v]) => { if (!sessionStorage.seeded) { localStorage.setItem(k, v); sessionStorage.seeded = 1; } }, [KEY, JSON.stringify(saved)]);
  await page.goto(URL);
  await page.click('#playBtn');
  await page.waitForTimeout(1600);
  return { ctx, page, errors };
}
const prefs = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)).prefs, KEY);
const gain = (page, i) => page.evaluate(i => window.__gains[i].gain.value, i);
const setSlider = (page, id, v) => page.evaluate(([id, v]) => {
  const r = document.getElementById(id); r.value = v;
  r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true }));
}, [id, v]);
const text = (page, sel) => page.locator(sel).textContent();

test('the Options button opens a panel with both volume sliders', async () => {
  const { ctx, page, errors } = await open();
  assert.equal(await text(page, '#optBtn'), 'Options');
  await page.click('#optBtn');
  assert.ok(await page.locator('#optOv').isVisible());
  assert.equal(await page.locator('#musVol').inputValue(), '80');
  assert.equal(await page.locator('#sfxVol').inputValue(), '80');
  assert.equal(await text(page, '#musVal'), '80');
  await page.click('#optDone');
  assert.ok(await page.locator('#optOv').isHidden());
  // tapping outside the panel closes it too
  await page.click('#optBtn');
  await page.mouse.click(5, 5);
  assert.ok(await page.locator('#optOv').isHidden());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the music slider sets the music level, turns it off at 0 and is remembered', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#optBtn');
  await page.waitForTimeout(800);
  assert.ok(Math.abs(await gain(page, 1) - 0.5) < 0.02, 'music starts at the old full level');
  await setSlider(page, 'musVol', 40);
  await page.waitForTimeout(800);
  assert.equal(await text(page, '#musVal'), '40');
  assert.ok(Math.abs(await gain(page, 1) - 0.125) < 0.01, `music gain ${await gain(page, 1)}`);
  assert.equal((await prefs(page)).mv, 40);
  await setSlider(page, 'musVol', 0);
  await page.waitForTimeout(800);
  assert.equal(await text(page, '#musVal'), 'Off');
  assert.ok(await gain(page, 1) < 0.005);
  assert.equal((await prefs(page)).music, false);
  await page.reload();
  await page.click('#playBtn');
  await page.click('#optBtn');
  assert.equal(await page.locator('#musVol').inputValue(), '0');
  assert.equal(await text(page, '#musVal'), 'Off');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the sounds slider sets the card sound level, and a tap on its left end turns them off', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#optBtn');
  assert.ok(Math.abs(await gain(page, 2) - 0.6) < 0.01, 'sounds start at the old level');
  const r = await page.locator('#sfxVol').boundingBox();
  await page.mouse.click(r.x + 2, r.y + r.height / 2);
  assert.equal(await page.locator('#sfxVol').inputValue(), '0');
  assert.equal(await text(page, '#sfxVal'), 'Off');
  assert.equal(await gain(page, 2), 0);
  await page.mouse.click(r.x + r.width - 2, r.y + r.height / 2);
  assert.equal(await page.locator('#sfxVol').inputValue(), '100');
  assert.ok(Math.abs(await gain(page, 2) - 0.9375) < 0.01, 'the top of the slider is a little louder than before');
  assert.equal((await prefs(page)).sv, 100);
  // music is left alone
  assert.equal((await prefs(page)).mv, 80);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('a game saved with the old Music off button opens with the music slider at Off', async () => {
  const S = null;
  for (const [music, want] of [[false, '0'], [true, '80']]) {
    const { ctx, page } = await open({ saved: { S, prefs: { music, draw: 3 } } });
    await page.click('#optBtn');
    assert.equal(await page.locator('#musVol').inputValue(), want, `music:${music}`);
    assert.equal(await page.locator('#sfxVol').inputValue(), '80');
    await ctx.close();
  }
});

test('the full screen button enters and leaves full screen in a browser tab', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#optBtn');
  assert.ok(await page.locator('#fsBtn').isVisible());
  assert.equal(await text(page, '#fsBtn'), 'Full screen');
  await page.click('#fsBtn');
  await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
  assert.ok(await page.locator('#optOv').isHidden());
  await page.click('#optBtn');
  assert.equal(await text(page, '#fsBtn'), 'Exit full screen');
  await page.click('#fsBtn');
  await page.waitForFunction(() => !document.fullscreenElement);
  await page.click('#optBtn');
  assert.equal(await text(page, '#fsBtn'), 'Full screen');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the installed app opens full screen', () => {
  const m = JSON.parse(readFileSync('manifest.webmanifest', 'utf8'));
  assert.equal(m.display, 'fullscreen');
});

test('the Options panel fits on phones held either way', async () => {
  for (const [w, h] of [[360, 640], [390, 844], [667, 375], [740, 360], [844, 390], [1024, 768]]) {
    const { ctx, page } = await open({ width: w, height: h });
    await page.click('#optBtn');
    for (const sel of ['#optOv .panel', '#musVol', '#sfxVol', '#fsBtn', '#optDone']) {
      const r = await page.locator(sel).boundingBox();
      assert.ok(r && r.y >= 0 && r.y + r.height <= h && r.x >= 0 && r.x + r.width <= w, `${sel} at ${w}x${h}`);
    }
    const s = await page.locator('#musVol').boundingBox();
    assert.ok(s.width >= 120 && s.height >= 30, `slider is easy to drag at ${w}x${h} (${s.width}x${s.height})`);
    await ctx.close();
  }
});
