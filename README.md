# Safina

Safina is a Windows desktop app for the **[pi](https://pi.dev)** coding agent.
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
- Use `Ctrl+N` for a new chat, `Ctrl+K` to search chats, and `Ctrl+B` to toggle the sidebar.
  `Esc` dismisses open controls or stops a running reply.

## Requirements

- Windows 10/11 x64
- A configured [pi CLI](https://pi.dev) on `PATH` or a `PI_BIN` environment variable pointing to it

## Install

Check [Releases](https://github.com/itsaxon/pi-studio/releases/latest) for available builds.
The current Windows build produces two files.

- `Safina-Setup-<version>.exe` installs the app for your Windows user.
- `Safina-Portable-<version>.exe` runs without installation.

## Build from source

Install dependencies and start development mode.

```powershell
npm ci
npm run dev        # Start Vite and Electron with renderer hot reload
```

Use a separate terminal for checks and packaging.

```powershell
npm run typecheck  # Check the main process and renderer
npm test           # Run regression tests
npm run test:ui    # Test the renderer in Electron
npm run dist       # Build Windows executables in release/
```

See [Building Safina on Windows](docs/BUILD.md) for prerequisites, packaging and verification.

## Architecture

Electron manages `pi --mode rpc` processes for active chats. The React renderer communicates
through a preload bridge. See the [architecture overview](docs/ARCHITECTURE.md).

## License

Safina uses the MIT license. The integrated REAL MEDIA code is distributed under
[Apache-2.0](resources/real-media/LICENSE) with its [notice](resources/real-media/NOTICE).
Video export uses the separate Windows x64 FFmpeg and FFprobe executables supplied by the optional npm packages. See [the third-party notices](resources/video/NOTICE.txt).
Your personal gallery, video projects and model credentials are excluded from the app package.
