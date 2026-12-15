import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
const URL = pathToFileURL(resolve('index.html')).href;
test('shots', async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[390, 844], [844, 390]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    const p = await ctx.newPage(); await p.goto(URL); await p.evaluate(() => document.fonts.ready);
    await p.click('#playBtn'); await p.waitForTimeout(1600); await p.click('#optBtn'); await p.waitForTimeout(300);
    const png = await p.screenshot({ type: 'jpeg', quality: 70 });
    console.log(`SHOT ${w}x${h} ` + png.toString('base64'));
    await ctx.close();
  }
  await b.close();
});
