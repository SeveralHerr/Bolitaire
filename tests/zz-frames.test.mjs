// Scratch: steps the game in virtual time (timers and every animation together) in a phone
// landscape window and prints one JPEG per 8 ms of game time, as base64 in the log.
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const KEY = 'klondike-swirl-v1';
const W = +(process.env.FW || 900), H = +(process.env.FH || 411);

const VT = () => {
  const vt = window.__vt = { on: false, now: 0, q: [], id: 1e6 }, M = new Map();
  const rs = window.setTimeout.bind(window), rc = window.clearTimeout.bind(window);
  window.setTimeout = (f, d, ...a) => { if (!vt.on) return rs(f, d, ...a); const id = ++vt.id; vt.q.push({ id, at: vt.now + (+d || 0), f, a }); return id; };
  window.clearTimeout = id => { vt.q = vt.q.filter(x => x.id !== id); rc(id); };
  const grab = () => document.getAnimations().forEach(a => { if (!M.has(a)) { a.pause(); M.set(a, { b: a.currentTime || 0, t0: vt.now }); } });
  const set = t => M.forEach((v, a) => { try { a.currentTime = v.b + (t - v.t0); } catch (e) {} });
  window.__freeze = () => { vt.on = true; grab(); };
  window.__step = dt => {
    const end = vt.now + dt;
    for (;;) {
      vt.q.sort((x, y) => x.at - y.at); const n = vt.q[0];
      if (!n || n.at > end) break;
      vt.q.shift(); set(n.at); vt.now = n.at; n.f(...n.a); grab();
    }
    vt.now = end; set(end); grab();
    return [...document.querySelectorAll('.card')].map(e => +e.style.zIndex);
  };
  window.__tapEl = el => {
    const r = el.getBoundingClientRect(), o = { bubbles: true, pointerId: 1, isPrimary: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new PointerEvent('pointerup', o));
  };
};

async function scene(b, file, name, setup, act, steps = 70) {
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await ctx.addInitScript(VT);
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto(pathToFileURL(resolve(file)).href);
  await p.click('#d3'); await p.click('#playBtn'); await p.waitForTimeout(1500);
  await p.evaluate(([k, s]) => {
    const d = JSON.parse(localStorage.getItem(k)), S = d.S;
    const mine = [...s.w, ...s.s, 39];
    for (const a of [...S.t, ...S.f, S.s, S.w]) for (const c of mine) { const i = a.indexOf(c); if (i >= 0) a.splice(i, 1); }
    S.t[6].push(39); S.w = s.w.slice(); S.s = S.s.concat(s.s);
    for (const a of S.t) if (a.length) S.up[a[a.length - 1]] = true;
    S.w.forEach(c => (S.up[c] = true)); S.s.forEach(c => (S.up[c] = false)); S.wf = s.wf;
    if (s.emptyStock) { S.t[0].unshift(...S.s); S.s = []; }
    localStorage.setItem(k, JSON.stringify(d));
  }, [KEY, setup]);
  await p.reload(); await p.click('#playBtn'); await p.waitForTimeout(1200);
  const clip = await p.evaluate(() => { const s = document.querySelectorAll('.slot'), a = s[0].getBoundingClientRect(), c = s[3].getBoundingClientRect(); return { x: Math.max(0, a.x - 20), y: Math.max(0, a.y - 14), width: c.right - a.x + 40, height: a.height + 34 }; });
  await p.evaluate(() => window.__freeze());
  await act(p);
  for (let i = 0; i <= steps; i++) {
    const z = await p.evaluate(dt => window.__step(dt), i ? 8 : 0);
    const img = (await p.screenshot({ clip, type: 'jpeg', quality: 82 })).toString('base64');
    console.log(`FRAME ${name} ${i * 8} ${img}`);
  }
  await ctx.close();
}

const stockTap = p => p.evaluate(() => window.__tapEl(document.querySelector('.slot')));
const undo = p => p.evaluate(() => document.getElementById('undoBtn').click());

test('frames', { timeout: 900000 }, async () => {
  const b = await chromium.launch();
  // Fan 8-9 over a few cards, stock empty (as in James's screenshot): the tap turns the waste over.
  const recycle = { w: [45, 46, 40, 41, 20, 47], wf: 2, s: [], emptyStock: true };
  // Fan of three over a few cards, cards left in the stock: the tap draws three.
  const draw = { w: [45, 46, 40, 41, 20, 47], wf: 3, s: [24, 23, 8, 7, 22] };
  // Same with only two left in the stock.
  const draw2 = { w: [45, 46, 40, 41, 20, 47], wf: 3, s: [8, 22] };
  for (const [file, tag] of [['index.html', 'v162']]) {
    await scene(b, file, `recycle-${tag}`, recycle, stockTap);
    await scene(b, file, `draw-${tag}`, draw, stockTap);
    await scene(b, file, `draw2-${tag}`, draw2, stockTap);
    await scene(b, file, `undo-${tag}`, draw, async p => { await stockTap(p); await p.evaluate(() => window.__step(600)); await undo(p); });
  }
  await b.close();
});
