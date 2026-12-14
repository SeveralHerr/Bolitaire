// Copies the game into dist/ and stamps the version from package.json.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
let html = await readFile('index.html', 'utf8');
if (!html.startsWith('<!DOCTYPE html>')) throw new Error('index.html must start with <!DOCTYPE html>');

html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta name="version" content="${pkg.version}">`);

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await writeFile('dist/index.html', html);
console.log(`Built dist/index.html (v${pkg.version}, ${(html.length / 1024).toFixed(1)} KB)`);
