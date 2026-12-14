# Bolitaire

[![CI](https://github.com/SeveralHerr/bolitaire/actions/workflows/ci.yml/badge.svg)](https://github.com/SeveralHerr/bolitaire/actions/workflows/ci.yml)

Klondike solitaire with a pixel-art, CRT-style look and a synth soundtrack. The whole game is one HTML file.

**[Play Bolitaire in your browser](https://severalherr.github.io/Bolitaire/)**

<p>
  <a href="docs/gameplay.mp4"><img src="docs/gameplay.gif" width="848" alt="Dragging cards and building a streak"></a>
</p>

## Play

Play at **[severalherr.github.io/Bolitaire](https://severalherr.github.io/Bolitaire/)**.

To install it as an app, open that link and:

- **Android (Chrome):** tap the menu, then **Install app**.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**.

Once installed it works offline. You can also download the game from the latest release and open it in a browser.

## Develop

```sh
npm ci
npx playwright install chromium
npm test        # browser tests
npm run build   # writes dist/
npm run media   # regenerates the gameplay GIF and MP4 in docs/ (needs ffmpeg)
npm run icons   # regenerates the app icons in icons/
```

To make a release, bump `version` in `package.json` and push to `main` (or push a tag such as `v1.0.1`).
