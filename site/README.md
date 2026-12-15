# Safina landing page

GitHub Pages serves this folder as a static site. No build step is required.

- `index.html` contains the product overview, download actions and feature sections.
- `site.css` defines the layout, product showcase grid and colours.
- `icon.png` is a copy of `build/icon.png` for the header, footer and favicon.
- `safina-home.png`, `safina-chat.png`, `safina-tasks.png`, `safina-create.png` and
  `safina-video.png` are captured from the desktop renderer's UI regression fixtures.

## Deployment

The [Pages workflow](../.github/workflows/pages.yml) uploads `site/` on a push to `main`
or manual dispatch. The project URL is [itsaxon.github.io/Safina](https://itsaxon.github.io/Safina/).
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
cp .test-build/ui/home-dark.png site/safina-home.png
cp .test-build/ui/chat.png site/safina-chat.png
cp .test-build/ui/board.png site/safina-tasks.png
cp .test-build/ui/generated.png site/safina-create.png
cp .test-build/ui/video-poster.png site/safina-video.png
```

If dimensions change, update the `width`/`height` attributes in `index.html` and the
`.shot-stage` aspect ratios in `site.css`. A missing image leaves a `.shot-missing`
caption state.

The download buttons link to [the latest release](https://github.com/itsaxon/Safina/releases/latest).
The Release workflow publishes `Safina-Setup-<version>.exe`,
`Safina-Portable-<version>.exe`, `Safina-<version>-arm64.dmg` and
`Safina-<version>-x64.dmg`.
