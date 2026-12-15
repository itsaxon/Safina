# Safina architecture

Safina is a macOS and Windows desktop workbench and local creation studio for the
[pi coding agent](https://github.com/earendil-works/pi). It is built with Electron 45,
React 19, TypeScript 7 and Vite 8. It runs pi in the folder chosen for each chat,
preferring a locally installed `pi` CLI and otherwise using the official
standalone runtime bundled with Safina; pi remains responsible for provider access and
credentials. A remote provider can receive prompts, attachments and file contents.

## Processes and trust boundaries

- **Renderer** (`src/renderer/`): React UI loaded from `dist/renderer/index.html` (or the
  Vite dev server). The BrowserWindow runs with `contextIsolation: true`,
  `nodeIntegration: false` and `sandbox: true`. It cannot navigate away from the app;
  window-open requests are denied and external links open through `shell.openExternal`
  only for http(s) URLs.
- **Preload** (`src/preload/`): `window.pi` bridge built into one CommonJS file by
  `vite.preload.config.mts`. It only requires Electron and runs inside the sandbox.
- **Main process** (`src/main/`): windows, IPC handlers, pi RPC processes, task scheduler,
  persistence and the private studio protocols.
- **Image studio frames** (`resources/real-media/`): served from
  `safina-media://studio` in sandboxed iframes (`allow-same-origin allow-scripts
  allow-downloads`), with no preload bridge. Their IndexedDB data lives on that origin.
- **Video files** are streamed over the private `safina-video://library/` protocol.
- **Typed IPC**: channels live in `src/shared/types.ts`, `src/shared/tasks.ts` and
  `src/shared/video.ts`. Every handler rejects calls that do not come from the main frame
  of a desktop window. The renderer gets a Content-Security-Policy at build time
  (`vite.config.ts`) that blocks remote scripts, frames and connections; media and
  document frames must use the private protocols or local/data/blob sources.

The image-studio frame's HTML/SVG preview remains an explicit exception to the main
window's CSP: generated HTML previews run in a sandboxed `srcdoc` iframe, so the main
policy allows inline scripts but still blocks network-loaded scripts.

## How a message travels

1. The React renderer calls `window.pi` through the preload bridge. Electron's main
   process handles the IPC request and finds or starts the chat's pi process.
2. `PiRpc` (`src/main/pi-rpc.ts`) sends JSON objects over stdin, one per line. It reads
   responses and events from stdout and matches command responses by request ID.
3. `SessionManager` (`src/main/session-manager.ts`) turns pi events into transcript items,
   status updates and deltas; pure parsing helpers live in `src/main/session-utils.ts`.
   The renderer batches text and thinking deltas per animation frame.
4. Each user message starts a new turn. The renderer groups the turn's assistant text,
   thinking and tool results for display. Raw items keep sequence numbers and saved entry
   IDs for editing and branching.
5. `agent_settled` ends an active run. A prompt handled directly by a command can return
   a `handled` disposition without starting an agent turn.

Chats use a long-lived `pi --mode rpc` process. Saved chats are read from disk before a
process is resumed. Safina can prepare idle processes for selected folders. Titles and
follow-up suggestions use separate `pi --print` requests with tools and session
persistence disabled.

## pi integration

See [PI-INTEGRATION.md](PI-INTEGRATION.md). In short, Safina uses pi's documented RPC mode,
ephemeral print mode, session/settings files under the pi agent directory, and a small
`--extension` that corrects a few model thinking-level descriptors at session start. Any
change to those private-to-pi shapes must be covered by the contract tests.

The bundled runtime, its resolution order and its update process are documented in
[EMBEDDED-PI.md](EMBEDDED-PI.md).

## RPC commands

| Purpose | Commands |
|---|---|
| Send or interrupt a turn | `prompt`, `steer`, `follow_up`, `clear_queue`, `abort` |
| Inspect a session | `get_state`, `get_session_stats`, `get_commands` |
| Manage chats and branches | `set_session_name`, `new_session`, `switch_session`, `get_fork_messages`, `fork`, `clone` |
| Select a model and reasoning effort | `get_available_models`, `set_model`, `set_thinking_level` |
| Run a shell command or compact context | `bash`, `compact` |
| Respond to an extension or export HTML | `extension_ui_response`, `export_html` |

## Desktop tools, tasks and creation studio

- **Workspace** (`src/main/workspace-tools.ts`): file discovery, read-only previews and
  Git changes. File previews validate the real path against the selected root, including
  directory junctions, and enforce limits of 512 KiB for text and 8 MiB for images.
- **Task board and schedules** (`src/main/tasks.ts`): one scheduler per profile. Changes
  to `tasks.json` are serialized and committed by writing a temporary file and replacing
  the old version. Claiming a scheduled run advances the next due time in the same write.
  A missed recurring schedule runs once at startup; an interrupted run stays interrupted.
  Scheduled jobs create ordinary pi chats, do not auto-approve extensions, time out after
  30 minutes and allow up to three concurrent runs.
- **Text providers** (`src/main/text-credentials.ts`, `text-provider-config.ts`,
  `pi-provider-catalog.ts`): the Settings → Text models catalog is read from the installed
  `@earendil-works/pi-ai` package (`builtinProviders()` plus environment-key discovery),
  with a small fallback list when the package cannot be loaded. Built-in and custom API
  provider keys are encrypted with `safeStorage` and injected only into pi child process
  environments. Custom providers live in `<userData>/text-models/custom-providers.json`;
  Safina generates a small pi extension there at launch so pi registers them without
  editing `~/.pi/agent` or installing global extensions.
- **Image studio** (`src/main/media.ts`, `resources/real-media/`): a private Electron
  protocol routes assets and the REAL MEDIA API without a listening socket. Built-in
  credentials come from Electron `safeStorage` or the environment. Imported galleries
  contribute JSON data and supported local images; code and provider settings in the
  chosen folder are never executed or copied. Originals, the gallery and optional provider
  configuration live in the profile's `image-studio` folder.
- **Video studio** (`src/main/video.ts`, `video-storage.ts`, `video-providers.ts`): a
  lightweight single-shot take library under the profile's `video-studio` folder. The
  renderer owns the take history in `studio.json`; opaque file IDs are served through
  `safina-video://library/` and provider adapters poll remote video jobs. First-frame images
  are copied into the local library. There is no storyboard, timeline or local video export.

## Storage

| Data | Location |
|---|---|
| pi settings, instructions and project sessions | pi agent directory (`PI_CODING_AGENT_DIR`, default `~/.pi/agent`) |
| Default-workspace sessions | `Documents/YYYY-MM-DD/` in the user's Documents folder (`SAFINA_DEFAULT_WORKSPACE` overrides it); local calendar day at creation |
| Bundled pi runtime | app resources `pi-runtime/`; development cache `.pi-cache/runtime/<platform>-<arch>/pi/` |
| Provider catalog snapshot | `resources/pi-runtime/provider-catalog.json`, copied into the bundled runtime |
| Safina profile (task board, Chromium state) | Electron `userData` (`safina` directory; `~/Library/Application Support/safina` on macOS, `%APPDATA%\safina` on Windows) |
| Task board | `<userData>/tasks.json` |
| Image studio | `<userData>/image-studio/` |
| Video studio | `<userData>/video-studio/` |
| Text provider settings | `<userData>/text-models/` (`custom-providers.json`, generated `custom-providers.extension.cjs`) |
| Keys | encrypted `*.enc` files in the relevant profile folder, or environment variables |

## Source map

| Path | Responsibility |
|---|---|
| `src/main/index.ts` | Electron windows, lifecycle, validated IPC handlers |
| `src/main/pi-rpc.ts`, `src/main/session-utils.ts` | pi process launch, RPC traffic, parsing helpers |
| `src/main/pi-runtime.ts` | Locates the bundled official pi runtime and provider catalog snapshot |
| `src/main/session-manager.ts`, `src/main/session-store.ts` | Session state machine, saved sessions, branches and usage |
| `src/main/tasks.ts`, `src/shared/tasks.ts`, `src/preload/tasks.ts` | Task scheduler, persistence and IPC |
| `src/main/media.ts`, `resources/real-media/` | Isolated image creation and gallery, imports and provider adapters |
| `src/main/video*.ts`, `src/shared/video.ts`, `src/preload/video.ts` | Single-shot video generation, provider adapters, local takes and media protocol |
| `src/main/workspace-tools.ts` | File discovery, read-only preview and Git changes |
| `src/main/key-store.ts`, `src/main/text-credentials.ts`, `src/main/text-provider-config.ts`, `src/main/pi-provider-catalog.ts` | Encrypted credentials, pi text provider catalog, custom API providers and pi environment injection |
| `src/main/packages.ts` | pi package catalog and install/remove/update helpers |
| `src/main/pi-thinking.ts` | pi extension correcting model thinking descriptors |
| `src/renderer/App.tsx`, `state.ts`, `storage.ts`, `attachments.ts`, `transcript.ts` | UI orchestration, event merging, persisted preferences, attachments, turn grouping |
| `src/renderer/styles/` | Ordered feature stylesheets imported by `main.tsx` |
| `src/shared/types.ts`, `src/preload/index.ts` | Typed IPC contract and `window.pi` bridge |
| `vite.config.ts`, `vite.preload.config.mts` | Renderer build with CSP, single-file sandboxed preload build |

## Runtime, controls and packaging

- `PI_BIN` overrides CLI discovery. Otherwise Safina checks `PATH`, then the login
  shell PATH on macOS, then the platform fallback (`~/.pi/agent/bin/pi` on macOS,
  `~/.pi/agent/bin/pi.cmd` on Windows), then the bundled official runtime. The bundled
  runtime lives in `Resources/pi-runtime/` in a packaged app; development builds use
  `.pi-cache/runtime/<platform>-<arch>/pi/` after `npm run pi:prepare`.
- `PI_CODING_AGENT_DIR` overrides the default pi directory and
  `PI_CODING_AGENT_SESSION_DIR` overrides the saved sessions directory.
- `SAFINA_DEFAULT_WORKSPACE` overrides the default Documents workspace; default-workspace
  sessions are stored in its `YYYY-MM-DD` date folders via pi's `--session-dir`.
- `npm run dev` sets `SAFINA_DEV=1` for Electron and loads the Vite renderer at
  `http://localhost:5273`. Packaged builds load `dist/renderer/index.html`.
- `npm run build` creates the renderer, compiles main/preload with TypeScript and bundles
  the preload entry. `npm run dist` / `dist:win` / `dist:mac` / `dist:mac:both` first run
  `scripts/prepare-pi-runtime.mjs` to download, checksum and stage the official standalone
  runtime for each target architecture, then package it as an extra resource. They pass
  `--publish never`; only `.github/workflows/release.yml` publishes assets.
- The default send key is `Enter`; `Shift+Enter` inserts a newline. Settings can switch
  sending to `⌘Enter` / `Ctrl+Enter` and configure the running-turn action.
- Shortcuts: `⌘N`/`Ctrl+N` new chat, `⌘K`/`Ctrl+K` search, `⌘B`/`Ctrl+B` toggle the
  sidebar, `⌘,`/`Ctrl+,` settings, `Esc` dismiss controls or stop a run.

## Quality gates and release

- `.github/workflows/ci.yml`: Node 22.19, `npm ci`, Electron presence check, release
  metadata check, oxlint, typecheck and unit/integration tests on Ubuntu; the built-renderer
  Electron UI regression suite runs on macOS with FFmpeg available for video fixtures.
- `npm test` covers RPC/session contracts, pi model thinking, video/image pipelines,
  workspace safety, tasks and storage. `npm run test:ui` runs the
  sandboxed preload smoke test plus the UI suites (`preload-smoke.cjs`, `ui.cjs`,
  `home-layout.cjs`, `activity-ui.cjs`, `sidebar-ui.cjs`, `thinking-ui.cjs`,
  `preferences-ui.cjs`, `models-ui.cjs`, `workbench.cjs`, `tasks-ui.cjs`,
  `media-ui.cjs`, `video-ui.cjs`).
- `scripts/verify-release-version.mjs` checks that the tag, `package.json`,
  `package-lock.json` and the Chinese manual agree. `scripts/verify-release-artifacts.mjs`
  checks expected Windows executables or macOS DMGs and their minimum size.

See [Building on Windows](BUILD.md) and [Building on macOS](BUILD-MACOS.md).
