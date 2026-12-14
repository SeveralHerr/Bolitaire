// Serves dist/ under /Bolitaire/ like GitHub Pages and checks the installable app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
let browser, server, base;

before(async () => {
  execFileSync('node', ['scripts/build.mjs']);
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith('/Bolitaire/')) { res.writeHead(404).end(); return; }
    let file = normalize(join('dist', path.slice('/Bolitaire/'.length) || 'index.html'));
    if (!file.startsWith('dist')) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(await readFile(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, 'localhost', r));
  base = `http://localhost:${server.address().port}/Bolitaire/`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => { await browser.close(); server.close(); });

test('Chrome sees the game as an installable app', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await ctx.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Test contexts are incognito, which Chrome never installs from; anything else is a real problem.
  assert.deepEqual(installabilityErrors.filter(e => e.errorId !== 'in-incognito'), []);
  const { url } = await cdp.send('Page.getAppManifest');
  assert.ok(url.endsWith('/Bolitaire/manifest.webmanifest'));
  await ctx.close();
});

test('the game loads offline once it has been opened', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now controlled by the service worker
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await ctx.setOffline(true);
  await page.reload();
  assert.equal(await page.title(), 'Bolitaire');
  await page.click('#playBtn');
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.card.up').count(), 7);
  assert.deepEqual(errors, []);
  await ctx.close();
});
