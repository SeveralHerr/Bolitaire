# Bolitaire

[![CI](https://github.com/SeveralHerr/bolitaire/actions/workflows/ci.yml/badge.svg)](https://github.com/SeveralHerr/bolitaire/actions/workflows/ci.yml)

Klondike solitaire with a pixel-art, CRT-style look, a synth soundtrack and real card sounds. The whole game is one HTML file.

**[Play Bolitaire in your browser](https://severalherr.github.io/Bolitaire/)**

<p>
  <a href="docs/gameplay.mp4"><img src="docs/gameplay.gif" width="848" alt="Dragging cards and building a streak"></a>
</p>

## Play

Play at **[severalherr.github.io/Bolitaire](https://severalherr.github.io/Bolitaire/)**.

Drag cards to move them, or double tap a card (double click with a mouse) to send it straight to a foundation pile at the top.

**Options** (bottom right) has volume sliders for the music and the card sounds, saved between visits, and a **Full screen** button when you play in a browser tab.

If you run out of moves, the game tells you whether that deal could have been won (it checks every card, including the face-down ones) and lets you replay the same deal from the start.

To install it as an app, open that link and:

- **Android (Chrome):** tap the menu, then **Install app**.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**.

Once installed it opens full screen on Android and works offline. You can also download the game from the latest release and open it in a browser.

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

## Credits

Card and chip sounds come from [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney ([kenney.nl](https://kenney.nl)), released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). They're trimmed, saved as mono MP3 and embedded in `index.html`. The music and the other sound effects are synthesized in the browser.
