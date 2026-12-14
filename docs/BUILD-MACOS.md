# Building Safina on macOS

Safina builds with [electron-builder](https://www.electron.build/). On macOS the
`build.mac` block produces an unsigned `.dmg` for the current architecture.
Windows keeps its NSIS and portable targets; see [BUILD.md](BUILD.md).

| Artifact | File | Notes |
|---|---|---|
| DMG | `release/Safina-<version>-<arch>.dmg` | Drag Safina into Applications |
| Unpacked app | `release/mac-<arch>/Safina.app` | Created by `npm run pack` |

## Prerequisites

- macOS 12 or newer, Apple Silicon (arm64) or Intel (x64)
- Node.js 20+ (`node --version`, `npm --version` work)
- A configured pi CLI to use the app; packaging does not require a login
- `brew install ffmpeg` for local MP4 and subtitle export

## Install and run

```bash
npm ci
npm run dev        # Vite on 5273 + Electron with renderer hot reload
```

`npm run dev` compiles the main process and preload bridge, starts Vite and opens
Electron. Renderer changes reload automatically. Restart the command after changing
`src/main` or `src/preload`.

Checks and a production run:

```bash
npm run typecheck
npm test
npm run test:ui
npm start          # npm run build && electron .
```

## Build

```bash
npm run pack       # release/mac-<arch>/Safina.app
npm run dist       # current platform, release/Safina-<version>-<arch>.dmg
npm run dist:mac   # force macOS when running on another host
```

`build.mac.target` lists `dmg` without an explicit architecture, so the build uses
the host architecture. To build both:

```bash
npx electron-builder --mac --arm64 --x64
```

The DMG is unsigned (`identity: null`). The first launch needs right-click → Open,
or an allow action under **System Settings → Privacy & Security**.

## Signing and notarization

To distribute outside your machine:

1. Remove `identity: null` from `build.mac`, or pass
   `--config.mac.identity="Developer ID Application: …"`.
2. Set `hardenedRuntime: true` and `gatekeeperAssess: false`, then configure
   `notarize` as described by electron-builder.
3. Submit with `xcrun notarytool` and staple the ticket.

## Bundled resources

- `resources/real-media` is the separately licensed REAL MEDIA studio and keeps its
  own `LICENSE` and `NOTICE`. Do not move it into the application source.
- `extraResources` copies the pi extension, icon, Inter font and REAL MEDIA into
  `Safina.app/Contents/Resources/`.
- macOS does not bundle FFmpeg. Video export resolves `FFMPEG_PATH` / `FFPROBE_PATH`,
  then `PATH`, then `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`.

User data, sessions, galleries and keys live under
`~/Library/Application Support/Safina` (development mode uses `pi-studio`) and are
never part of the package.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Could not find the pi CLI` | Run `pi --version`; set `PI_BIN` to the executable if it is not on PATH |
| Finder launch cannot find pi | Safina reads the login shell PATH once, then checks `~/.pi/agent/bin/pi`, `~/.local/bin/pi`, `/opt/homebrew/bin/pi`, `/usr/local/bin/pi` |
| Video export reports missing ffmpeg | `brew install ffmpeg`, or set `FFMPEG_PATH` / `FFPROBE_PATH` |
| Image studio page is empty | Keep `resources/real-media` intact and run `npm install` so `@fontsource-variable/inter` is present |
| DMG is blocked as damaged | The build is unsigned; right-click → Open, or sign and notarize as above |
