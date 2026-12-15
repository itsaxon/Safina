# Safina

Safina is a local-first desktop **workbench and creation studio** for the [pi coding agent](https://pi.dev), for macOS and Windows. It runs pi through its RPC mode — preferring a local `pi` CLI when present and otherwise using the official standalone runtime bundled with Safina — and adds image and video production on top of your own providers.

[中文使用说明](docs/SAFINA-ZH.md) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Releases](https://github.com/itsaxon/Safina/releases/latest)

![Safina home screen](site/safina-home.png)

## What it does

**Workbench**

- Start chats in a project folder or reopen saved pi sessions from the sidebar. Branch, edit a message, clone and export conversations.
- Read replies while they stream, expand the work log, attach images, and jump between turns.
- Preview project files, inspect Git changes and open the folder in your editor or terminal.
- Run work on a five-column task board with acceptance checklists, or schedule one-off, daily and weekly pi runs. Keep Safina running for on-time execution.
- Browse the models and thinking levels pi reports, manage provider keys for pi in Settings, and browse the pi package catalog.
- Use light/dark themes and a compact, customizable sidebar. `⌘N`/`Ctrl+N` starts a chat, `⌘K`/`Ctrl+K` searches, `⌘B`/`Ctrl+B` toggles the sidebar, and `Esc` stops a running reply.

**Creation studio**

- **Images:** generate from a prompt and up to four references, batch variations, compare and zoom results, keep a local gallery with favourites, select and delete several images at once, and attach images to chats.
- **Videos:** choose Seedance, Wan or MiniMax, write a prompt, optionally add a first frame, and generate one lightweight take at a time. Adjust aspect ratio, resolution, duration and sound, cancel a running local wait, and search the local call history for finished takes or failed attempts. No provider-specific code, storyboard or timeline is required; save a copy of any finished clip.
- Image and video keys are stored with the operating system's encryption (or read from environment variables). Image jobs support a default model and a per-run spend cap; video providers are configured separately.

| Chat | Task board |
|---|---|
| ![Safina chat](site/safina-chat.png) | ![Safina task board](site/safina-tasks.png) |

| Image studio | Video studio |
|---|---|
| ![Safina image studio](site/safina-create.png) | ![Safina video studio](site/safina-video.png) |

## Requirements

- macOS 12+ (Apple Silicon or Intel) or Windows 10/11 x64
- No separate pi installation is required: Safina bundles the official pi standalone runtime. A local `pi` CLI on `PATH` is used first when present; `PI_BIN` overrides discovery.
- Node.js 22.12+ only when building from source

Chat models, credentials and project sessions live in the pi agent directory (`~/.pi/agent`), shared by the bundled and local runtimes. The default workspace is the user's Documents folder; new chats created there are stored under `Documents/YYYY-MM-DD/` by their local creation date, while still appearing together in the sidebar's Chats list. Without a local pi, add model API keys in Settings → Text models; subscription sign-in through `pi auth login` requires a local pi CLI. Image and video providers are separate: image generation uses Ark or an OpenAI-compatible image endpoint, and video generation supports Seedance, Wan and MiniMax. A provider may receive your prompts, references and file contents. App titles and suggested follow-ups are also generated through pi.

## Install

Download the latest build from [Releases](https://github.com/itsaxon/Safina/releases/latest):

- `Safina-Setup-<version>.exe` installs Safina for your Windows user.
- `Safina-Portable-<version>.exe` runs without installation.
- `Safina-<version>-arm64.dmg` and `Safina-<version>-x64.dmg` are unsigned macOS builds for Apple Silicon and Intel. Right-click → Open the first time, or allow the app under **System Settings → Privacy & Security**.

Current builds are unsigned. See [Building on macOS](docs/BUILD-MACOS.md) for signing and notarization notes if you distribute the app yourself.

## Build from source

Requires Node.js 22.12 or newer. The lockfile is `package-lock.json`; use npm.

```bash
npm ci
npm run pi:prepare # only when this machine has no local pi; packaging does this automatically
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

The bundled runtime's source, resolution order, packaging and maintenance process are documented in [docs/EMBEDDED-PI.md](docs/EMBEDDED-PI.md).

User data lives under the Electron profile directory (`~/Library/Application Support/safina` on macOS, `%APPDATA%\safina` on Windows). Project sessions and pi configuration remain in `~/.pi/agent`; default-workspace sessions are stored in `Documents/YYYY-MM-DD/`.

## Contributing

Bug reports, reproductions and focused pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before starting on a larger change. Security issues should follow [SECURITY.md](SECURITY.md).

## License

Safina is MIT licensed. The integrated REAL MEDIA code is distributed under [Apache-2.0](resources/real-media/LICENSE) with its [notice](resources/real-media/NOTICE). The bundled pi runtime is distributed under the MIT License; its license, Bun's linked-library notices and the provider catalog are inside the app's `pi-runtime` resources. Windows builds bundle the x64 FFmpeg binaries listed in the [third-party notices](resources/video/NOTICE.txt) for test fixtures. Your personal gallery, video takes, credentials and pi sessions are not part of the app package.
