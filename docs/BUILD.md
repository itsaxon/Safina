# Building Safina on Windows

Safina uses [electron-builder](https://www.electron.build/) to create Windows x64
installers and a portable executable. macOS builds use the DMG targets described in
[BUILD-MACOS.md](BUILD-MACOS.md).

| Artifact | File | Notes |
|---|---|---|
| NSIS installer | `release/Safina-Setup-<version>.exe` | Per-user install, choose the folder, uninstall entry |
| Portable | `release/Safina-Portable-<version>.exe` | Single self-extracting `.exe`, no install |
| Unpacked app | `release/win-unpacked/Safina.exe` | Created by `npm run pack` |

Builds are unsigned by default. Windows may show a SmartScreen warning.

## Prerequisites

- Windows 10 or 11, x64.
- **Node.js 22.12 or newer** (CI uses Node 22.19). `node --version` and `npm --version`
  should work.
- No separate [pi CLI](https://pi.dev) is needed for the packaged app: the build downloads,
  verifies and bundles the official pi standalone runtime. `npm run dev` and `npm start`
  use a local pi when present; otherwise run `npm run pi:prepare` first.
- Internet access for dependencies, the Electron binary, packaging tools and the pinned
  pi runtime release assets (runtime downloads use `SAFINA_PI_RUNTIME_BASE_URL` when set).

## Install dependencies and run checks

Run these commands from the repository root. The lockfile is `package-lock.json`; use npm.

```powershell
npm ci
node scripts/ensure-electron.cjs
npm run verify:release-version
npm run lint
npm run typecheck
npm test
npm run test:ui
```

`npm run dev` compiles the main process and bundled preload, starts Vite on port 5273
and opens Electron. Renderer changes reload automatically. Restart the command after
changing `src/main` or `src/preload`. `npm start` builds and runs the local app with the
bundled renderer. The UI suite needs FFmpeg on `PATH` for its video fixtures; the
`@ffmpeg-installer/win32-x64` optional dependency already provides it.

### Missing Electron or esbuild binaries

npm can skip install scripts through policy or cache settings. The repository allowlists
Electron 45's install script and exposes a presence check with a clear error:

```powershell
node scripts/ensure-electron.cjs
```

If Electron is still missing, run `node node_modules/electron/install.js` and check that
`node_modules/electron/path.txt` exists. esbuild was replaced by Vite 8's Rolldown
pipeline and is no longer a direct dependency.

## Build the installers

```powershell
npm run dist:win
```

The build runs in four stages:

1. `npm run build`: Vite bundles the renderer into `dist/renderer/` (with the production
   Content-Security-Policy injected), `tsc` compiles main/preload/shared into `dist/`, and
   `vite build --config vite.preload.config.mts` emits the single-file sandboxed preload
   at `dist/preload/index.js`.
2. `node scripts/prepare-pi-runtime.mjs --platform win32 --arch x64 --require-catalog`:
   downloads the official standalone runtime and its SHA-256 manifest entry, extracts it
   under `.pi-cache/runtime/win32-x64/pi/`, and copies the pi/bun licenses, notice and
   provider catalog next to the executable. The download directory is git-ignored.
3. `electron-builder --win --publish never`: packages NSIS and portable targets for x64
   using the `build` block in `package.json`. The `build/after-pack.cjs` hook embeds the
   icon and version in `Safina.exe` when `rcedit-x64.exe` is available in the
   electron-builder cache.
4. `--publish never` keeps builds local. Only the Release workflow uploads assets, so a
   local or tag build cannot fail for a missing GitHub token or publish twice.

The desktop build copies the application code and licensed resources under
`resources/real-media` separately from the application archive. The image creation module
does not need an external Node process, a web server or the original project folder. Do
not add a local image library, API keys, provider overrides or output caches to the
packaged resource list.

The pinned official pi runtime is copied to `resources/pi-runtime/` inside the installed
app (the target is `Resources/pi-runtime/` in the packaging output). Keep it outside the
asar archive; pi cannot execute from inside `app.asar`. The build scripts use
`--require-catalog`, so packaging fails instead of silently shipping a provider catalog
for a different pi version. The design and update steps are in
[EMBEDDED-PI.md](EMBEDDED-PI.md).

For version 0.4.0 the output directory includes:

```text
release/
  Safina-Setup-0.4.0.exe        NSIS installer
  Safina-Portable-0.4.0.exe     portable exe
  *.blockmap                    differential-update blocks
  win-unpacked/                 unpacked app used by the packagers
```

Git ignores `release/`. Update `package.json` and `package-lock.json` together (for
example with `npm version --no-git-tag-version`), update the heading of
`docs/SAFINA-ZH.md`, then tag `v0.4.0`. `npm run verify:release-version` checks all of
these before anything is built.

For a quick local test, build only the unpacked app:

```powershell
npm run pack
& .\release\win-unpacked\Safina.exe
```

`npm run verify:release-artifacts -- --platform win` checks that both expected
executables exist and are at least 40 MB.

## CI

### Landing page

`.github/workflows/pages.yml` publishes `site/` to GitHub Pages on every push to `main`
(and on manual dispatch). The URL is **https://itsaxon.github.io/Safina/**.

### Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main`, pull requests and manual dispatch:

- **Checks** on Ubuntu: Node 22.19, `npm ci`, Electron presence, release metadata check,
  oxlint, typecheck and `npm test`.
- **UI** on macOS: installs FFmpeg when missing, builds, and runs `npm run test:ui` —
  the sandboxed preload smoke test and the Electron renderer regression suite.

### Release

`.github/workflows/release.yml` runs when a `v*` tag is pushed. It first verifies that
the tag matches `package.json`, `package-lock.json` and the Chinese manual heading, then
builds in parallel:

- **Windows** (`windows-latest`): Node 22.19, `npm ci`, typecheck, unit tests,
  `npm run dist:win`, and `verify-release-artifacts --platform win`.
- **macOS** (`macos-latest`): Node 22.19, `npm ci`, typecheck, unit tests,
  `npm run dist:mac:both`, and `verify-release-artifacts --platform mac`.
- **Publish** (Ubuntu): downloads both artifact sets and creates or updates the GitHub
  Release with the installers, portable exe and both DMGs.

The workflow assumes the tag version matches `package.json` (`v0.4.0` → `0.4.0`).
`GITHUB_TOKEN` only needs the workflow's `contents: write` permission; no personal token
or signing secret is required. The runner can download electron-builder's cached tools
(NSIS, winCodeSign); retry the job if those downloads time out. The default workflow
builds unsigned executables.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Electron failed to install correctly` | Check `node_modules/electron/dist/electron.exe`, run `node scripts/ensure-electron.cjs`, then `npm ci` again if needed |
| Missing Electron or esbuild binary | Run `node node_modules/electron/install.js`; esbuild is no longer required directly |
| `EPERM` / `EBUSY` while packaging | Close any running copy of the unpacked build before retrying |
| electron-builder download timeout | Retry the build after checking the network connection |
| pi runtime download or checksum fails | Check access to the pinned GitHub release, set `SAFINA_PI_RUNTIME_BASE_URL` to a mirror, or run `npm run pi:prepare -- --force` |
| `provider-catalog.json is for pi ...` | Run `npm run pi:catalog` after changing the runtime version, then rerun the build |
| Blank window | Check for `dist/renderer/index.html` and run `npm run test:ui` |
| UI video tests fail finding ffmpeg | Ensure `ffmpeg` is on `PATH` (the optional Windows FFmpeg package normally provides it) |
