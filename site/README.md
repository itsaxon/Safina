# Safine landing page

GitHub Pages serves this folder as a static site. No build step is required.

- `index.html` contains the product overview, download actions and feature sections.
- `site.css` defines the layout, product showcase grid and colours.
- `icon.png` is a copy of `build/icon.png` for the header, footer and favicon.
- `safine-home.png`, `safine-chat.png`, `safine-tasks.png`, `safine-create.png` and
  `safine-video.png` are captured from the desktop renderer's UI regression fixtures.

## Deployment

The [Pages workflow](../.github/workflows/pages.yml) uploads `site/` on a push to `main`
or manual dispatch. The project URL is [itsaxon.github.io/Safine](https://itsaxon.github.io/Safine/).
Select **GitHub Actions** under **Settings → Pages → Build and deployment** if needed.

## Local preview

Run the following command from the repository root.

```sh
node scripts/serve-site.mjs
```

Open [the local site](http://127.0.0.1:8080/). Pass `--port 3000` to use another port.

## Updating the screenshots

`npm run test:ui` captures the built Electron renderer with synthetic fixtures into
`.test-build/ui/`. Copy the latest captures into this folder:

```sh
cp .test-build/ui/home-dark.png site/safine-home.png
cp .test-build/ui/chat.png site/safine-chat.png
cp .test-build/ui/board.png site/safine-tasks.png
cp .test-build/ui/generated.png site/safine-create.png
cp .test-build/ui/video-poster.png site/safine-video.png
```

If dimensions change, update the `width`/`height` attributes in `index.html` and the
`.shot-stage` aspect ratios in `site.css`. A missing image leaves a `.shot-missing`
caption state.

The download buttons link to [the latest release](https://github.com/itsaxon/Safine/releases/latest).
The Release workflow publishes `Safine-Setup-<version>.exe`,
`Safine-Portable-<version>.exe`, `Safine-<version>-arm64.dmg` and
`Safine-<version>-x64.dmg`.
