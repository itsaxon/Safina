# Building Safina on Windows

The [electron-builder](https://www.electron.build/) configuration creates two Windows x64 executables.
macOS builds use the DMG target described in [BUILD-MACOS.md](BUILD-MACOS.md).

| Artifact | File | Notes |
|---|---|---|
| NSIS installer | `release/Safina-Setup-<version>.exe` | Per-user install, choose the folder, uninstall entry |
| Portable | `release/Safina-Portable-<version>.exe` | Single self-extracting `.exe`, no install |

The default builds are unsigned. Windows may display a SmartScreen warning.

## Prerequisites

- Windows 10 or 11, x64.
- **Node.js 20 or newer** (CI uses Node 20). `node --version` and `npm --version` should work.
- A configured [pi CLI](https://pi.dev) to use the app. Verify `pi --version` in a new terminal
  or set `PI_BIN` to the executable path. Packaging works without pi.
- Internet access for the initial dependency, Electron and packaging-tool downloads.

## Install dependencies and run checks

Run these commands from the repository root.

```powershell
npm ci
npm run typecheck
npm test
npm run test:ui
```

`npm run dev` compiles the main process and preload bridge, starts Vite on port 5273
and opens Electron. Renderer changes reload automatically. Restart the command after
changing the main process or preload bridge. `npm start` builds and runs the local app
with the bundled renderer.

### Missing Electron or esbuild binaries

When npm skips install scripts, `node_modules/electron/dist/electron.exe` or the esbuild
binary may be missing. The release workflow uses the packages' own installers.

```powershell
node node_modules/electron/install.js
Test-Path node_modules/electron/dist/electron.exe
node node_modules/esbuild/install.js
node -e "require('esbuild').transformSync('const ok = 1')"
```

## Build the installers

```powershell
npm run dist
```

`npm run dist` builds for the current platform; `npm run dist:win` is the explicit
Windows command and is what CI uses.

The build runs in two stages.

1. `npm run build` → Vite bundles the renderer into `dist/renderer/`, `tsc` compiles the main
   process, preload and shared types into `dist/main/`, `dist/preload/`, `dist/shared/`.
2. `electron-builder --win` → packages NSIS and portable targets for x64 using the `build`
   block in `package.json`. The `build/after-pack.cjs` hook embeds the icon and version in
   `Safina.exe` when `rcedit-x64.exe` is available in the electron-builder cache.

The desktop build copies the application code and licensed resources under
`resources/real-media` separately from the application archive. The image creation module
does not need an external Node process, a web server or the original project folder.
Do not add a local image library, API keys, provider overrides or output caches to
the packaged resource list.

The output directory includes the following files for version 0.2.1.

```text
release/
  Safina-Setup-0.2.1.exe        NSIS installer
  Safina-Portable-0.2.1.exe     portable exe
  latest.yml                    update metadata
  *.blockmap                    differential-update blocks
  win-unpacked/                 unpacked app used by the packagers
```

Git ignores `release/`. Set the version in `package.json` before tagging.

For a quick test, build just the unpacked app.

```powershell
npm run pack
& .\release\win-unpacked\Safina.exe
```

## Sanity-check the build

The PowerShell checker reads the expected filenames and version from `package.json` and
checks that both executables are at least 40 MB. It launches the portable build, waits for
the packaged renderer URL on the local debugging port and stops the process tree it started.
Its Electron profile and pi session paths are under `.test-build/`.

```powershell
# Check the current version and launch the portable build
.\scripts\verify-build.ps1

# Exercise the packaged dashboard, schedule, provider list and gallery (Node 22.4+)
pwsh -NoProfile -File scripts/verify-build.ps1 -CheckRenderer -ReleaseDir release/production -TimeoutSeconds 90

# Check the filenames and sizes without launching anything
.\scripts\verify-build.ps1 -ArtifactsOnly

# Select another debugging port or allow more startup time
.\scripts\verify-build.ps1 -Port 9555 -TimeoutSeconds 90

# Test only the unpacked app after npm run pack
.\scripts\verify-build.ps1 -PortablePath "release/win-unpacked/Safina.exe"
```

For a manual check, launch the installer or portable build and open a chat in a test folder.
If Safina cannot find pi, check the `PATH` or `PI_BIN` available to the process that launched it.
Explorer and an already open terminal may have different environment variables.

## CI

### Landing page

`.github/workflows/pages.yml` publishes `site/` to GitHub Pages on every push to `main` (and on
manual dispatch). The URL is **https://itsaxon.github.io/pi-studio/**.

Select **GitHub Actions** under **Settings → Pages → Build and deployment** if the workflow
cannot enable Pages automatically.

### Release

`.github/workflows/release.yml` runs when a `v*` tag is pushed. The workflow uses
`windows-latest`, Node 20 and `npm ci`. It runs the Electron and esbuild install scripts,
builds with `npm run dist`, checks that both executables are at least 40 MB, then attaches
`release/*.exe` and `release/latest*.yml` to the GitHub Release for the tag.

The workflow assumes the following.

- The tag version matches `package.json` (`v0.2.1` → `0.2.1`). The package version controls
  the output filenames.
- `GITHUB_TOKEN` may create releases. In **Settings → Actions → General → Workflow permissions**,
  choose **Read and write permissions** if the repository or organization default is read-only.
- The runner can download electron-builder's cached tools (NSIS, winCodeSign). These downloads
  occasionally time out. Retry the job if needed.
- The default workflow builds unsigned executables without signing secrets.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Electron failed to install correctly` | Check `node_modules/electron/dist/electron.exe` and `node_modules/electron/path.txt` |
| Missing Electron or esbuild binary | Follow the installer steps above |
| `EPERM` / `EBUSY` while packaging | Close any running copy of the unpacked build before retrying |
| electron-builder download timeout | Retry the build after checking the network connection |
| `verify-build.ps1` times out | Run the portable executable manually and check that the chosen port is free |
| Blank window | Check for `dist/renderer/index.html` and run `npm run test:ui` |
