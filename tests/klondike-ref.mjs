// Independent Klondike rules for the solver tests: dealing, replaying a solution move by move,
// a brute-force search with no shortcuts, and random late-game positions. Shares no code with the game.

export const suit = c => Math.floor(c / 13), rank = c => c % 13 + 1, red = c => suit(c) === 1 || suit(c) === 2;
export function rng(seed) { let r = seed; return () => (r = (r * 16807) % 2147483647) / 2147483647; }
export function shuffled(rnd) { const d = [...Array(52).keys()]; for (let i = 51; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; }
// Same dealing as the game: cards come off the end of the deck.
export function deal(deck, draw) {
  const d = deck.slice(), x = { t: [[], [], [], [], [], [], []], f: [[], [], [], []], s: [], w: [], up: Array(52).fill(false), draw };
  for (let i = 0; i < 7; i++) for (let j = 0; j <= i; j++) { const c = d.pop(); x.t[i].push(c); x.up[c] = j === i; }
  x.s = d; return x;
}
const clone = x => JSON.parse(JSON.stringify(x));
const fOK = (x, c, i) => { const f = x.f[i]; return f.length ? suit(f.at(-1)) === suit(c) && rank(c) === rank(f.at(-1)) + 1 : rank(c) === 1; };
const tOK = (x, c, i) => { const t = x.t[i]; return t.length ? x.up[t.at(-1)] && red(t.at(-1)) !== red(c) && rank(c) === rank(t.at(-1)) - 1 : rank(c) === 13; };
const flip = (x, i) => { const t = x.t[i]; if (t.length && !x.up[t.at(-1)]) x.up[t.at(-1)] = true; };
function drawOnce(x) {
  if (x.s.length) for (let k = 0; k < x.draw && x.s.length; k++) { const c = x.s.pop(); x.up[c] = true; x.w.push(c); }
  else { x.s = x.w.reverse(); x.w = []; x.s.forEach(c => (x.up[c] = false)); }
}
// Plays a solver line move by move under the game's rules; throws on anything illegal.
export function replay(start, path) {
  const x = clone(start);
  for (const [n, mv] of path.entries()) {
    const where = () => { for (let i = 0; i < 7; i++) { const k = x.t[i].indexOf(mv.c); if (k >= 0) return { p: 't', i, k }; }
      for (let i = 0; i < 4; i++) if (x.f[i].at(-1) === mv.c) return { p: 'f', i }; return null; };
    let src;
    if (mv.from === 's') {
      let guard = 0;
      while (x.w.at(-1) !== mv.c) { if (!x.s.length && !x.w.length || ++guard > 200) throw new Error(`move ${n}: ${mv.c} never comes up in the deck`); drawOnce(x); }
      src = { p: 'w' };
    } else { src = where(); if (!src) throw new Error(`move ${n}: ${mv.c} is not on top of anything playable`); }
    if (src.p === 't' && !x.up[mv.c]) throw new Error(`move ${n}: ${mv.c} is face down`);
    if (src.p === 't' && mv.to === 'f' && src.k !== x.t[src.i].length - 1) throw new Error(`move ${n}: ${mv.c} is not a top card`);
    const cards = src.p === 't' ? x.t[src.i].slice(src.k) : [mv.c];
    if (mv.to === 'f') {
      const i = [0, 1, 2, 3].find(i => fOK(x, mv.c, i)); if (i == null) throw new Error(`move ${n}: ${mv.c} cannot go to a foundation`);
      x.f[i].push(mv.c);
    } else {
      if (src.p === 't' && src.i === mv.j) throw new Error(`move ${n}: same column`);
      if (!tOK(x, mv.c, mv.j)) throw new Error(`move ${n}: ${mv.c} cannot go on column ${mv.j}`);
      x.t[mv.j].push(...cards);
    }
    if (src.p === 't') { x.t[src.i].splice(src.k); flip(x, src.i); }
    else if (src.p === 'w') x.w.pop(); else x.f[src.i].pop();
  }
  // finish as the game's auto-complete would: deck empty and every card face up
  if (!x.s.length && !x.w.length && x.t.every(t => t.every(c => x.up[c]))) {
    for (let g = 0; g < 60; g++) for (let i = 0; i < 7; i++) { const t = x.t[i]; if (!t.length) continue; const c = t.at(-1); const j = [0, 1, 2, 3].find(j => fOK(x, c, j)); if (j != null) x.f[j].push(t.pop()); }
  }
  return x.f.every(f => f.length === 13);
}
// Independent brute force: every legal single move (draws included), exact positions, no shortcuts.
export function naive(start, cap = 200000) {
  const key = x => JSON.stringify([x.t.map(c => c.map(k => (x.up[k] ? k : -1 - k))), x.f.map(f => f.length ? f.at(-1) : -1).sort(), x.s, x.w]);
  const seen = new Set([key(start)]), todo = [clone(start)];
  while (todo.length) {
    if (seen.size > cap) return 'unknown';
    const x = todo.pop();
    if (x.f.every(f => f.length === 13)) return 'win';
    const next = [];
    const push = y => { const k = key(y); if (!seen.has(k)) { seen.add(k); next.push(y); } };
    if (x.w.length) { const c = x.w.at(-1);
      for (let i = 0; i < 4; i++) if (fOK(x, c, i)) { const y = clone(x); y.f[i].push(y.w.pop()); push(y); }
      for (let i = 0; i < 7; i++) if (tOK(x, c, i)) { const y = clone(x); y.t[i].push(y.w.pop()); push(y); } }
    for (let i = 0; i < 7; i++) { const t = x.t[i];
      for (let k = 0; k < t.length; k++) { if (!x.up[t[k]]) continue;
        if (k === t.length - 1) for (let j = 0; j < 4; j++) if (fOK(x, t[k], j)) { const y = clone(x); y.f[j].push(y.t[i].pop()); flip(y, i); push(y); }
        for (let j = 0; j < 7; j++) if (j !== i && tOK(x, t[k], j)) { const y = clone(x); y.t[j].push(...y.t[i].splice(k)); flip(y, i); push(y); } } }
    for (let i = 0; i < 4; i++) if (x.f[i].length) for (let j = 0; j < 7; j++) if (tOK(x, x.f[i].at(-1), j)) { const y = clone(x); y.t[j].push(y.f[i].pop()); push(y); }
    if (x.s.length || x.w.length) { const y = clone(x); drawOnce(y); push(y); }
    todo.push(...next.reverse());
  }
  return 'lose';
}
// Random late-game positions: foundations part built, the rest spread over the columns
// (some face down) and the deck. Small enough for the brute force to finish.
export function endgame(rnd, draw, left = 14) {
  for (;;) {
    const h = [0, 0, 0, 0]; let rest = 52;
    while (rest > left) { const u = Math.floor(rnd() * 4); if (h[u] < 13) { h[u]++; rest--; } }
    const cards = []; for (let u = 0; u < 4; u++) for (let r = h[u]; r < 13; r++) cards.push(u * 13 + r);
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    const x = { t: [[], [], [], [], [], [], []], f: [[], [], [], []], s: [], w: [], up: Array(52).fill(false), draw };
    for (let u = 0; u < 4; u++) for (let r = 0; r < h[u]; r++) { x.f[u].push(u * 13 + r); x.up[u * 13 + r] = true; }
    const ns = Math.floor(rnd() * Math.min(9, cards.length));
    x.s = cards.splice(0, ns);
    for (const c of cards) x.t[Math.floor(rnd() * 7)].push(c);
    // face down below, a properly built run on top
    for (const t of x.t) { if (!t.length) continue; let k = t.length - 1; x.up[t[k]] = true;
      while (k > 0 && red(t[k - 1]) !== red(t[k]) && rank(t[k - 1]) === rank(t[k]) + 1 && rnd() < 0.7) { k--; x.up[t[k]] = true; } }
    return x;
  }
}
