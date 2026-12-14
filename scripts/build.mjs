// Builds the site into dist/: the game, the web app manifest, the service worker and icons.
import { readFile, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
let html = await readFile('index.html', 'utf8');
if (!html.startsWith('<!DOCTYPE html>')) throw new Error('index.html must start with <!DOCTYPE html>');
html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="version" content="${pkg.version}">`);
JSON.parse(await readFile('manifest.webmanifest', 'utf8')); // must be valid JSON

// The cache name changes whenever the game changes, so installed copies update.
const hash = createHash('sha256').update(html).digest('hex').slice(0, 8);
const sw = (await readFile('sw.js', 'utf8')).replace('__VERSION__', `${pkg.version}-${hash}`);

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await writeFile('dist/index.html', html);
await writeFile('dist/sw.js', sw);
await cp('manifest.webmanifest', 'dist/manifest.webmanifest');
await cp('icons', 'dist/icons', { recursive: true });
console.log(`Built dist/ (v${pkg.version}, cache ${pkg.version}-${hash})`);
