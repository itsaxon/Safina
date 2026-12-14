# Building Safine on macOS

Safine builds with [electron-builder](https://www.electron.build/). The `build.mac` block
produces unsigned DMGs for Apple Silicon and Intel. Windows keeps its NSIS and portable
targets; see [BUILD.md](BUILD.md).

| Artifact | File | Notes |
|---|---|---|
| DMG | `release/Safine-<version>-<arch>.dmg` | Drag Safine into Applications |
| Unpacked app | `release/mac-<arch>/Safine.app` | Created by `npm run pack` |

## Prerequisites

- macOS 12 or newer, Apple Silicon (arm64) or Intel (x64)
- Node.js 22.12 or newer (`node --version`, `npm --version` work)
- A configured pi CLI to use the app; packaging does not require a login
- `brew install ffmpeg` for local MP4 and subtitle export and for the video UI tests

## Install and run

```bash
npm ci
node scripts/ensure-electron.cjs
npm run dev        # Vite on 5273 + Electron with renderer hot reload
```

`npm run dev` compiles the main process and bundled preload, starts Vite and opens
Electron. Renderer changes reload automatically. Restart the command after changing
`src/main` or `src/preload`.

On macOS, `npm run dev` and `npm start` first rebrand the local Electron bundle in
`node_modules/electron/dist` as `Safine.app` (bundle name, icon and `path.txt`). This makes
the Dock tooltip, menu bar and app switcher show Safine during development. `npm ci`
restores the stock Electron bundle, and the next dev or start command reapplies the brand.

Checks and a production run:

```bash
npm run verify:release-version
npm run lint
npm run typecheck
npm test
npm run test:ui    # needs ffmpeg on PATH or FFMPEG_PATH for video fixtures
npm start          # npm run build && electron .
```

## Build

```bash
npm run pack            # release/mac-<arch>/Safine.app
npm run dist            # current platform, one DMG
npm run dist:mac        # force macOS when needed, host architecture
npm run dist:mac:both   # arm64 and x64 DMGs, used by the Release workflow
```

The DMG is unsigned (`identity: null`). The first launch needs right-click → Open, or an
allow action under **System Settings → Privacy & Security**.

```bash
node scripts/verify-release-artifacts.mjs --platform mac --arch host
```

Checks the DMG for the current host architecture; without `--arch` it requires both
`arm64` and `x64`.

## Signing and notarization

To distribute outside your machine without Gatekeeper warnings:

1. Remove `identity: null` from `build.mac`, or pass
   `--config.mac.identity="Developer ID Application: …"`.
2. Set `hardenedRuntime: true` and `gatekeeperAssess: false`, then configure
   `notarize` as described by electron-builder.
3. Submit with `xcrun notarytool` and staple the ticket.

The Release workflow intentionally builds unsigned DMGs. Add signing secrets and
notarization steps there when you are ready to ship signed builds.

## Bundled resources

- `resources/real-media` is the separately licensed REAL MEDIA studio and keeps its
  own `LICENSE` and `NOTICE`. Do not move it into the application source.
- `extraResources` copies the pi extension, icon, Inter font and REAL MEDIA into
  `Safine.app/Contents/Resources/`.
- macOS does not bundle FFmpeg. Video export resolves `FFMPEG_PATH` / `FFPROBE_PATH`,
  then `PATH`, then `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`.
- `dist/preload/index.js` is the only preload entry. It is bundled by
  `vite.preload.config.mts` and runs with Electron's sandbox enabled.

User data lives under `~/Library/Application Support/Safine`. On first launch after
upgrading from earlier builds, Safine moves tasks, studio projects and encrypted keys
from the legacy profile into the new location without overwriting existing Safine data
before any studio data is opened. Chromium runtime folders Electron creates at startup
do not block the migration. The image gallery's IndexedDB history index is tied to its
protocol origin and is not moved automatically; originals and gallery files in
`image-studio/` remain intact. pi sessions stay in `~/.pi/agent` unless overridden.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Could not find the pi CLI` | Run `pi --version`; set `PI_BIN` to the executable if it is not on PATH |
| Finder launch cannot find pi | Safine reads the login shell PATH once, then checks `~/.pi/agent/bin/pi`, `~/.local/bin/pi`, `/opt/homebrew/bin/pi`, `/usr/local/bin/pi` |
| Video export or UI tests report missing ffmpeg | `brew install ffmpeg`, or set `FFMPEG_PATH` / `FFPROBE_PATH` |
| Image studio page is empty | Keep `resources/real-media` intact and run `npm ci` so `@fontsource-variable/inter` is present |
| DMG is blocked as damaged | The build is unsigned; right-click → Open, or sign and notarize as above |
| `Electron failed to install correctly` | Run `node scripts/ensure-electron.cjs`; if that fails, `npm ci` and check `node_modules/electron/path.txt` |
