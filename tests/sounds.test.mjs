// Checks the card sounds embedded in index.html without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const block = html.match(/const SND=\{([\s\S]*?)\n\};/);
const SND = Object.fromEntries([...(block?.[1] ?? '').matchAll(/(\w+):'([A-Za-z0-9+/=]+)'/g)].map(m => [m[1], m[2]]));

test('every card sound is embedded', () => {
  assert.deepEqual(Object.keys(SND).sort(), ['chip', 'deal', 'payout', 'place', 'shuffle', 'snap', 'turn']);
});

test('each card sound is a small MP3', () => {
  for (const [k, b64] of Object.entries(SND)) {
    const buf = Buffer.from(b64, 'base64');
    const mp3 = buf.subarray(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
    assert.ok(mp3, `${k} is not an MP3`);
    assert.ok(buf.length > 1000 && buf.length < 30000, `${k} is ${buf.length} bytes`);
  }
});

test('every sound the game plays has a volume', () => {
  const vol = html.match(/const SVOL=\{([^}]*)\}/)[1];
  for (const k of Object.keys(SND)) assert.match(vol, new RegExp(`\\b${k}:\\.?\\d`), `${k} has no volume`);
  for (const k of html.matchAll(/smp\('(\w+)'/g)) assert.ok(k[1] in SND, `smp('${k[1]}') has no sound`);
});
