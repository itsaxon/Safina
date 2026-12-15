# Building Safina on macOS

Safina builds with [electron-builder](https://www.electron.build/). The `build.mac` block
produces unsigned DMGs for Apple Silicon and Intel. Windows keeps its NSIS and portable
targets; see [BUILD.md](BUILD.md).

| Artifact | File | Notes |
|---|---|---|
| DMG | `release/Safina-<version>-<arch>.dmg` | Drag Safina into Applications |
| Unpacked app | `release/mac-<arch>/Safina.app` | Created by `npm run pack` |

## Prerequisites

- macOS 12 or newer, Apple Silicon (arm64) or Intel (x64)
- Node.js 22.12 or newer (`node --version`, `npm --version` work)
- No separate pi CLI is needed for the packaged app: the build downloads and bundles the
  official pi standalone runtime. For `npm run dev` or `npm start` without a local pi,
  run `npm run pi:prepare` first.
- `brew install ffmpeg` for the video UI test fixtures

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
`node_modules/electron/dist` as `Safina.app` (bundle name, icon and `path.txt`). This makes
the Dock tooltip, menu bar and app switcher show Safina during development. `npm ci`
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
npm run pack            # release/mac-<arch>/Safina.app
npm run dist            # current platform, one DMG
npm run dist:mac        # force macOS when needed, host architecture
npm run dist:mac:both   # arm64 and x64 DMGs, used by the Release workflow
```

Each packaging command runs `scripts/prepare-pi-runtime.mjs` for the requested
architecture(s) before electron-builder, so the installed app contains
`Safina.app/Contents/Resources/pi-runtime/` with the official standalone pi binary, its
licenses, notice and provider catalog. The matching release asset is downloaded into
`.pi-cache/` and verified against `build/pi-runtime.json`. See
[EMBEDDED-PI.md](EMBEDDED-PI.md).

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
3. Make sure the nested `Contents/Resources/pi-runtime/pi` executable is covered by the
   signature as well.
4. Submit with `xcrun notarytool` and staple the ticket.

The Release workflow intentionally builds unsigned DMGs. Add signing secrets and
notarization steps there when you are ready to ship signed builds.

## Bundled resources

- `resources/real-media` is the separately licensed REAL MEDIA studio and keeps its
  own `LICENSE` and `NOTICE`. Do not move it into the application source.
- `resources/pi-runtime` holds the tracked pi/Bun license texts, notice and provider
  catalog snapshot. The standalone binary itself is downloaded during packaging; it is
  copied to `Contents/Resources/pi-runtime/`.
- `extraResources` copies the pi extension, bundled pi runtime, icon, Inter font and
  REAL MEDIA into `Safina.app/Contents/Resources/`.
- macOS does not bundle FFmpeg. The video UI test fixtures resolve `FFMPEG_PATH`,
  then `PATH`, then `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`.
- `dist/preload/index.js` is the only preload entry. It is bundled by
  `vite.preload.config.mts` and runs with Electron's sandbox enabled.

User data lives under `~/Library/Application Support/safina`. Project sessions and pi
configuration stay in `~/.pi/agent` unless overridden; default-workspace sessions live in
`~/Documents/YYYY-MM-DD/`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Could not find a pi runtime` | Reinstall Safina; if you use a local pi, run `pi --version` and set `PI_BIN` if it is not on PATH |
| Finder launch cannot find pi | Safina reads the login shell PATH once, then checks `~/.pi/agent/bin/pi`, `~/.local/bin/pi`, `/opt/homebrew/bin/pi`, `/usr/local/bin/pi` |
| Packaging fails resolving `.pi-cache/runtime/...` | Run `npm run pi:prepare -- --platform darwin --arch <arm64|x64>` (or the `npm run dist*` script) and retry |
| Video UI tests report missing ffmpeg | `brew install ffmpeg`, or set `FFMPEG_PATH` |
| Image studio page is empty | Keep `resources/real-media` intact and run `npm ci` so `@fontsource-variable/inter` is present |
| DMG is blocked as damaged | The build is unsigned; right-click → Open, or sign and notarize as above |
| `Electron failed to install correctly` | Run `node scripts/ensure-electron.cjs`; if that fails, `npm ci` and check `node_modules/electron/path.txt` |
