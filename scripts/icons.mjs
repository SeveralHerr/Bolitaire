// Renders the app icons in icons/ from HTML. Run: node scripts/icons.mjs
import { chromium } from 'playwright';

const html = (size, card) => `<!DOCTYPE html><html><head>
<link href="https://fonts.googleapis.com/css2?family=Silkscreen&display=swap" rel="stylesheet">
<style>
html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden}
body{display:grid;place-items:center;
  background:
    radial-gradient(circle at 28% 30%,#e8423f 0 22%,transparent 23%),
    radial-gradient(circle at 75% 78%,#1a86d9 0 26%,transparent 27%),
    conic-gradient(from 40deg at 50% 50%,#c7332f,#173a52,#1a86d9,#121a1c,#c7332f);}
body::after{content:"";position:fixed;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,.12) 0 ${size/128}px,transparent ${size/128}px ${size/64}px)}
.c{width:${card}%;aspect-ratio:5/7;background:#f4ecd9;border:${size/64}px solid #cdbf9f;border-radius:${size/24}px;
  box-shadow:0 ${size/40}px 0 rgba(0,0,0,.45);transform:rotate(-8deg);position:relative;color:#e8423f;
  font-family:Silkscreen,monospace}
.r{position:absolute;left:9%;top:5%;font-size:${size*card/100*0.28}px;line-height:1}
.s{position:absolute;left:50%;top:56%;transform:translate(-50%,-50%);font-family:system-ui,sans-serif;font-size:${size*card/100*0.72}px;line-height:1}
</style></head><body><div class="c"><span class="r">B</span><span class="s">♥︎</span></div></body></html>`;

const out = [
  ['icons/icon-192.png', 192, 50],
  ['icons/icon-512.png', 512, 50],
  ['icons/icon-maskable-512.png', 512, 40], // fits the maskable safe zone
  ['icons/apple-touch-icon.png', 180, 50],
];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
for (const [path, size, card] of out) {
  const p = await browser.newPage({ viewport: { width: size, height: size } });
  await p.setContent(html(size, card), { waitUntil: 'networkidle' });
  await p.screenshot({ path });
  await p.close();
  console.log(path);
}
await browser.close();
