// The "could this deal have been won?" solver, run straight from index.html in Node.
// Checked against independent rules: every win it finds is replayed move by move, and on
// small positions its answer must match a brute-force search with no shortcuts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rng, shuffled, deal, replay, naive, endgame } from './klondike-ref.mjs';

const html = readFileSync(resolve('index.html'), 'utf8');
const from = html.indexOf('/* ---------- could this deal be won?'), to = html.indexOf('let SOLVE_MS=');
assert.ok(from > 0 && to > from, 'solver section found in index.html');
const solveKlondike = new Function(html.slice(from, to) + ';return solveKlondike')();

const C = (r, s) => 'SHDC'.indexOf(s) * 13 + 'A23456789TJQK'.indexOf(r);
const clone = x => JSON.parse(JSON.stringify(x));
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const p90 = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.9))] : 0; };

// A deal where nothing can ever move: every face-up column card is a red 2-5, the deck has no
// aces and no black 2, 3 or 4, so no card has anywhere to go.
function deadDeck() {
  const tops = ['2H', '2D', '3H', '3D', '4H', '4D', '5H'].map(x => C(x[0], x[1]));
  const down = ['AS', 'AH', 'AD', 'AC', '2S', '2C', '3S', '3C', '4S', '4C', 'KS', 'KH', 'KD', 'KC', 'QS', 'QH', 'QD', 'QC', 'JS', 'JH', 'JD'].map(x => C(x[0], x[1]));
  const used = new Set([...tops, ...down]);
  const stock = [...Array(52).keys()].filter(c => !used.has(c));
  assert.equal(stock.length, 24);
  const order = []; let k = 0; // cards in the order the deal takes them off the deck
  for (let i = 0; i < 7; i++) for (let j = 0; j <= i; j++) order.push(j === i ? tops[i] : down[k++]);
  return [...stock, ...order.reverse()];
}

test('a deal where nothing can ever move is proved lost at once, in both draw modes', () => {
  for (const draw of [1, 3]) {
    const start = deal(deadDeck(), draw);
    assert.ok(start.t.every(t => [C('2', 'H'), C('2', 'D'), C('3', 'H'), C('3', 'D'), C('4', 'H'), C('4', 'D'), C('5', 'H')].includes(t.at(-1))));
    const r = solveKlondike(start, { ms: 5000 });
    assert.equal(r.result, 'lose', `draw ${draw}`);
    assert.ok(r.ms < 1000, `took ${r.ms} ms`);
  }
});

test('the draw mode matters: a position that only Draw 1 can finish', () => {
  // Diamonds need 6D next, but Draw 3 only ever shows 9D, TD and 7D from this deck.
  const up = Array(52).fill(true); [25, 31, 32, 33, 34, 35, 36, 38].forEach(c => (up[c] = false));
  const st = {
    t: [[C('Q', 'D')], [], [], [], [], [], []],
    f: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24], [26, 27, 28, 29, 30], [39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51]],
    s: [32, 25, 35, 31, 36, 34, 38, 33], w: [], up, draw: 1,
  };
  const one = solveKlondike(st, { ms: 3000, path: true });
  assert.equal(one.result, 'win');
  assert.ok(replay(st, one.path), 'Draw 1 line replays to a win');
  assert.equal(naive(st), 'win');
  const st3 = { ...clone(st), draw: 3 };
  assert.equal(solveKlondike(st3, { ms: 3000 }).result, 'lose');
  assert.equal(naive(st3), 'lose');
});

test('random deals: every win it finds replays legally, in both draw modes', { timeout: 600000 }, () => {
  for (const draw of [1, 3]) {
    const rnd = rng(draw === 1 ? 4242 : 9191);
    const n = { win: 0, lose: 0, unknown: 0 }, wins = [];
    for (let g = 0; g < 20; g++) {
      const start = deal(shuffled(rnd), draw), before = JSON.stringify(start);
      const r = solveKlondike(start, { ms: 2000, path: true });
      assert.equal(JSON.stringify(start), before, 'solver must not change the position it is given');
      n[r.result]++;
      if (r.result === 'win') { wins.push(r.ms); assert.ok(replay(start, r.path), `draw ${draw} deal ${g}: the winning line does not replay`); }
      assert.ok(r.ms < 2600, `draw ${draw} deal ${g}: ran ${r.ms} ms past a 2000 ms limit`);
    }
    console.log(`# Draw ${draw}: ${n.win} won, ${n.lose} lost, ${n.unknown} undecided of 20; win found in median ${median(wins)} ms, 90th pct ${p90(wins)} ms`);
    assert.ok(n.win >= 10, `Draw ${draw}: expected most random deals to be solved as wins`);
  }
});

test('agrees with a brute-force search on random endgames, in both draw modes', { timeout: 600000 }, () => {
  for (const draw of [1, 3]) {
    const rnd = rng(draw === 1 ? 777 : 31337);
    let compared = 0, losses = 0, skipped = 0;
    for (let g = 0; g < 200; g++) {
      const st = endgame(rnd, draw, 8 + Math.floor(rnd() * 10));
      const want = naive(st, 60000);
      if (want === 'unknown') { skipped++; continue; }
      const r = solveKlondike(st, { ms: 5000, path: true });
      assert.equal(r.result, want, `endgame ${g} (draw ${draw}): solver says ${r.result}, brute force says ${want}\n${JSON.stringify(st)}`);
      if (r.result === 'win') assert.ok(replay(st, r.path), `endgame ${g} (draw ${draw}): winning line does not replay`);
      compared++; if (want === 'lose') losses++;
    }
    console.log(`# Draw ${draw}: ${compared} endgames agree with brute force (${losses} lost), ${skipped} too big for it`);
    assert.ok(compared >= 150);
  }
});

test('gives up honestly: a time limit or node limit ends in "unknown"', () => {
  // A hard Draw 1 deal that takes the solver well over a second.
  const rnd = rng(12345); let deck; for (let g = 0; g <= 3; g++) deck = shuffled(rnd);
  const start = deal(deck, 1);
  const t = Date.now(), r = solveKlondike(start, { ms: 150 });
  assert.equal(r.result, 'unknown');
  assert.ok(Date.now() - t < 600, `stopped after ${Date.now() - t} ms`);
  assert.equal(solveKlondike(start, { ms: 60000, nodes: 2000 }).result, 'unknown');
});

test('proves real losses: late-game positions that brute force shows cannot be won', { timeout: 300000 }, () => {
  // Found by searching random endgames for ones the brute force proves lost (12 per draw mode).
  const lost = JSON.parse(readFileSync(resolve('tests/lost-endgames.json'), 'utf8'));
  assert.ok(lost.filter(x => x.draw === 1).length >= 10 && lost.filter(x => x.draw === 3).length >= 10);
  const ms = [];
  for (const [i, st] of lost.entries()) {
    assert.equal(naive(st), 'lose', `fixture ${i} is lost`);
    const r = solveKlondike(st, { ms: 5000 });
    assert.equal(r.result, 'lose', `fixture ${i} (draw ${st.draw}): solver says ${r.result}\n${JSON.stringify(st)}`);
    ms.push(r.ms);
  }
  console.log(`# ${lost.length} lost endgames proved lost; median ${median(ms)} ms, slowest ${Math.max(...ms)} ms`);
});
