# Safina landing page

GitHub Pages serves this folder as a static site. No build step is required.

- `index.html` contains the page and the fallback illustration.
- `site.css` defines the layout and colours.
- `icon.png` is a copy of `build/icon.png` for the header, footer and favicon.
- `safina-chat.png` shows the desktop app using sample chat data.

## Deployment

The [Pages workflow](../.github/workflows/pages.yml) uploads `site/` on a push to `main`
or manual dispatch. The project URL is [itsaxon.github.io/pi-studio](https://itsaxon.github.io/pi-studio/).
Select **GitHub Actions** under **Settings → Pages → Build and deployment** if needed.

## Local preview

Run the following command from the repository root.

```sh
node scripts/serve-site.mjs
```

Open [the local site](http://127.0.0.1:8080/). Pass `--port 3000` to use another port.

## Updating the preview

`npm run test:ui` captures the Electron renderer with a test bridge. Review
`.test-build/ui/chat.png` and copy it to `site/safina-chat.png` to refresh the preview.
If the dimensions change, update the image dimensions in `index.html` and the
`.shot-stage` aspect ratio in `site.css`. A missing screenshot reveals the HTML illustration.

The download buttons link to [the latest release](https://github.com/itsaxon/pi-studio/releases/latest).
The Windows workflow builds `Safina-Setup-<version>.exe` and `Safina-Portable-<version>.exe`.
