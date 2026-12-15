# Safine

Safine is a local-first desktop **workbench and creation studio** for the [pi coding agent](https://pi.dev), for macOS and Windows. It runs the `pi` CLI you already use for chats, tasks and planning, and adds image and video production on top of your own providers.

[中文使用说明](docs/SAFINE-ZH.md) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Releases](https://github.com/itsaxon/Safine/releases/latest)

![Safine home screen](site/safine-home.png)

## What it does

**Workbench**

- Start chats in a project folder or reopen saved pi sessions from the sidebar. Branch, edit a message, clone and export conversations.
- Read replies while they stream, expand the work log, attach images, and jump between turns.
- Preview project files, inspect Git changes and open the folder in your editor or terminal.
- Run work on a five-column task board with acceptance checklists, or schedule one-off, daily and weekly pi runs. Keep Safine running for on-time execution.
- Browse the models and thinking levels pi reports, manage provider keys for pi in Settings, and browse the pi package catalog.
- Use light/dark themes and a compact, customizable sidebar. `⌘N`/`Ctrl+N` starts a chat, `⌘K`/`Ctrl+K` searches, `⌘B`/`Ctrl+B` toggles the sidebar, and `Esc` stops a running reply.

**Creation studio**

- **Images:** generate from a prompt and up to four references, batch variations, compare and zoom results, keep a local gallery with favourites, select and delete several images at once, and attach images to chats.
- **Videos:** turn a script into episodes, reusable assets, storyboard shots and takes; trim and arrange clips; add voice, music and subtitles; then export MP4, SRT, ASS or a Jianying draft locally.
- Image and video keys are stored with the operating system's encryption (or read from environment variables). Image jobs support a default model and a per-run spend cap; video providers are configured separately.

| Chat | Task board |
|---|---|
| ![Safine chat](site/safine-chat.png) | ![Safine task board](site/safine-tasks.png) |

| Image studio | Video studio |
|---|---|
| ![Safine image studio](site/safine-create.png) | ![Safine video studio](site/safine-video.png) |

## Requirements

- macOS 12+ (Apple Silicon or Intel) or Windows 10/11 x64
- A configured [pi CLI](https://pi.dev) on `PATH`, or a `PI_BIN` environment variable pointing to it
- FFmpeg for local video export: Windows builds bundle FFmpeg and FFprobe; on macOS run `brew install ffmpeg` (or set `FFMPEG_PATH` / `FFPROBE_PATH`)
- Node.js 22.12+ only when building from source

Chat models, credentials and saved sessions use your local pi setup. Image and video providers are separate: image generation uses Ark or an OpenAI-compatible image endpoint, and video generation supports Seedance, Wan and MiniMax. A provider may receive your prompts, references and file contents. App titles and suggested follow-ups are also generated through pi.

## Install

Download the latest build from [Releases](https://github.com/itsaxon/Safine/releases/latest):

- `Safine-Setup-<version>.exe` installs Safine for your Windows user.
- `Safine-Portable-<version>.exe` runs without installation.
- `Safine-<version>-arm64.dmg` and `Safine-<version>-x64.dmg` are unsigned macOS builds for Apple Silicon and Intel. Right-click → Open the first time, or allow the app under **System Settings → Privacy & Security**.

Current builds are unsigned. See [Building on macOS](docs/BUILD-MACOS.md) for signing and notarization notes if you distribute the app yourself.

## Build from source

Requires Node.js 22.12 or newer. The lockfile is `package-lock.json`; use npm.

```bash
npm ci
npm run dev        # Vite renderer plus Electron with hot reload
```

Checks and packaging:

```bash
npm run verify:release-version
npm run lint
npm run typecheck
npm test           # unit and integration tests
npm run test:ui    # built renderer regression suite in Electron (needs ffmpeg for video fixtures)
npm run dist       # package for the current platform into release/
```

See [Building on Windows](docs/BUILD.md) and [Building on macOS](docs/BUILD-MACOS.md). Release tags follow `v<package.json version>`; the [Release workflow](.github/workflows/release.yml) builds Windows installers plus arm64/x64 macOS DMGs and publishes them together.

## Architecture

Electron owns the desktop window, a sandboxed preload bridge and the `pi --mode rpc` processes used by active chats. The sandboxed process structure, typed IPC contract, local studio protocols, profile storage and pi integration points are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The pi-facing surface is covered by [docs/PI-INTEGRATION.md](docs/PI-INTEGRATION.md).

User data lives under the Electron profile directory (`~/Library/Application Support/Safine` on macOS, `%APPDATA%\Safine` on Windows); pi sessions remain in `~/.pi/agent`. On first launch after upgrading from earlier Safina builds, tasks, studio projects and encrypted keys are migrated from the legacy profile without overwriting existing Safine data. Browser-side state tied to the old names — the image gallery's history index and local UI preferences such as theme or sidebar layout — starts fresh; original images, gallery files, workspace folders and pi sessions remain intact.

## Contributing

Bug reports, reproductions and focused pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before starting on a larger change. Security issues should follow [SECURITY.md](SECURITY.md).

## License

Safine is MIT licensed. The integrated REAL MEDIA code is distributed under [Apache-2.0](resources/real-media/LICENSE) with its [notice](resources/real-media/NOTICE). Video export launches FFmpeg and FFprobe as separate executables; Windows builds bundle the x64 binaries listed in the [third-party notices](resources/video/NOTICE.txt). Your personal gallery, video projects, credentials and pi sessions are not part of the app package.
