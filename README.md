# Bolitaire

[![CI](https://github.com/SeveralHerr/bolitaire/actions/workflows/ci.yml/badge.svg)](https://github.com/SeveralHerr/bolitaire/actions/workflows/ci.yml)

Klondike solitaire with a pixel-art, CRT-style look and a synth soundtrack. The whole game is one HTML file.

<p>
  <img src="docs/title.png" width="420" alt="Title screen">
  <img src="docs/game.png" width="420" alt="A game in progress">
</p>

<p>
  <img src="docs/gameplay.gif" width="420" alt="Dragging cards and building a streak">
  <img src="docs/win.gif" width="420" alt="Auto-complete and the win screen">
</p>

## Play

Open `index.html` in a browser, or download the latest release.

## Develop

```sh
npm ci
npx playwright install chromium
npm test        # browser tests
npm run build   # writes dist/
npm run media   # regenerates docs/ screenshots and GIFs (needs ffmpeg)
```

To make a release, bump `version` in `package.json` and push to `main` (or push a tag such as `v1.0.1`).
