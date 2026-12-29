# Crimson Atlas Studios

Source of [crimsonatlasstudios.github.io](https://crimsonatlasstudios.github.io). Static HTML, CSS and JavaScript, with no build step.

## Run locally

```
python3 -m http.server
```

Then open http://localhost:8000.

The globe needs a server. When `index.html` is opened as a file, a static image is shown instead.

## Structure

```
index.html          Home page
games/<name>/       One folder per game
privacy/, support/  Text pages
assets/css/main.css Shared styles
assets/css/game.css Shared styles for game pages
assets/js/globe.js  WebGL globe on the home page
_template/          Starting point for a new game page (not published)
```

## Add a game

1. Copy `_template` to `games/<name>` and fill in the text and images. Override the `--page-*` colours in the game's own stylesheet, as in `games/dor/dor.css`.
2. Add a `.feature` block to `index.html`.
3. For the globe, add a 900 x 900 image to `assets/img/globe` and its file name to `data-images` in `index.html`.
4. Update `privacy/index.html`, `support/index.html` and `sitemap.xml`.

## Deploy

GitHub Pages publishes the `main` branch.

## Licences

Fonts are licensed under the SIL Open Font License. See `assets/fonts`.
