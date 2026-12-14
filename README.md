# Safina

Safina is a macOS and Windows desktop app for the **[pi](https://pi.dev)** coding agent.
It runs your local `pi` CLI and uses the models and credentials you configure there.
Your chosen provider may receive prompts and file contents. Safina also uses pi for
automatic chat titles and follow-up suggestions.

[中文使用说明](docs/SAFINA-ZH.md)

## What it does

- Track work on a five-column board, review results against a checklist and send feedback on a rerun.
- Schedule one-time, daily or weekly jobs separately. Keep Safina running for on-time execution.
- Choose from models reported by pi, grouped by provider. Search by model name or ID and adjust supported thinking levels separately.
- Choose a theme and customize button, text and background colors in **Settings → Appearance**.
- Search project files, view changes and inspect sources in the tabbed workspace.
- In **Create images**, start with a prompt, add references and choose model settings. Browse and favorite images, import a REAL MEDIA gallery, or attach a result to a chat.
- In **Create videos**, turn a script into episodes, reusable assets and shots. Import media or generate it, compare takes, trim and arrange clips, then mix dialogue and music. Export MP4, subtitles or a Jianying draft locally.
- Set the video provider under **Settings → Video models**. Text planning uses your selected pi model. Stills use the image studio default and its spending limit. Video requests are billed separately. Stopping local polling may leave a remote job running.
- Start chats in a project folder or reopen a saved pi chat.
- Read each reply as it streams. Expand the work log to inspect tool calls, errors and output.
- Attach images, edit messages or start a conversation branch.
- Use `⌘N` (`Ctrl+N`) for a new chat, `⌘K` (`Ctrl+K`) to search chats, and `⌘B` (`Ctrl+B`) to toggle the sidebar.
  `Esc` dismisses open controls or stops a running reply.

## Requirements

- macOS 12+ (Apple Silicon or Intel) or Windows 10/11 x64
- Node.js 20+ to build from source
- A configured [pi CLI](https://pi.dev) on `PATH` or a `PI_BIN` environment variable pointing to it
- FFmpeg for video export: `brew install ffmpeg` on macOS; Windows builds bundle their own copies

## Install

Check [Releases](https://github.com/itsaxon/pi-studio/releases/latest) for available builds.

- `Safina-Setup-<version>.exe` installs the app for your Windows user.
- `Safina-Portable-<version>.exe` runs without installation.
- `Safina-<version>-<arch>.dmg` is the unsigned macOS build; right-click → Open the first time.

## Build from source

Install dependencies and start development mode.

```bash
npm ci
npm run dev        # Start Vite and Electron with renderer hot reload
```

Use a separate terminal for checks and packaging.

```bash
npm run typecheck  # Check the main process and renderer
npm test           # Run regression tests
npm run test:ui    # Test the renderer in Electron
npm run dist       # Build for the current platform into release/
```

Use `npm run dist:win` or `npm run dist:mac` to target one platform explicitly.
See [Building on Windows](docs/BUILD.md) and [Building on macOS](docs/BUILD-MACOS.md).

## Architecture

Electron manages `pi --mode rpc` processes for active chats. The React renderer communicates
through a preload bridge. See the [architecture overview](docs/ARCHITECTURE.md).

## License

Safina uses the MIT license. The integrated REAL MEDIA code is distributed under
[Apache-2.0](resources/real-media/LICENSE) with its [notice](resources/real-media/NOTICE).
Video export launches FFmpeg and FFprobe as separate executables. Windows builds bundle the
x64 binaries listed in [the third-party notices](resources/video/NOTICE.txt); macOS uses the
system `ffmpeg` / `ffprobe` from `PATH`, `/opt/homebrew/bin` or `/usr/local/bin`.
Your personal gallery, video projects and model credentials are excluded from the app package.
