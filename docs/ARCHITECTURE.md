# Safina architecture

Safina is a Windows desktop app built with Electron, React, TypeScript and Vite.
It runs the local `pi` CLI in the working directory selected for each chat.
pi handles provider access. A remote provider can receive prompts and file contents.

## How a message travels

1. The React renderer calls `window.pi` through the preload bridge. Electron's main
   process handles the IPC request and finds or starts the chat's pi process.
2. `PiRpc` sends JSON objects over stdin, one per line. It reads responses and events
   from stdout and matches command responses by request ID.
3. `SessionManager` turns pi events into transcript items, status updates and deltas.
   The renderer batches text and thinking deltas per animation frame.
4. Each user message starts a new turn. The renderer groups the turn's assistant text,
   thinking and tool results for display. The raw items keep their sequence numbers
   and saved entry IDs for editing and branching.
5. `agent_settled` ends an active run. A prompt handled directly by a command can
   return a `handled` disposition without starting an agent turn.

Chats use a long-lived `pi --mode rpc` process. Saved chats can be read from disk
before resuming a process. Safina can also prepare idle processes for selected folders.
Title and follow-up suggestions use separate `pi --print` requests with tools and
session persistence disabled.

## RPC commands

| Purpose | Commands |
|---|---|
| Send or interrupt a turn | `prompt`, `steer`, `follow_up`, `clear_queue`, `abort` |
| Inspect a session | `get_state`, `get_session_stats`, `get_commands` |
| Manage chats and branches | `set_session_name`, `new_session`, `switch_session`, `get_fork_messages`, `fork`, `clone` |
| Select a model and reasoning effort | `get_available_models`, `set_model`, `set_thinking_level` |
| Run a shell command or compact context | `bash`, `compact` |
| Respond to an extension or export HTML | `extension_ui_response`, `export_html` |

## Desktop tools

The right workspace groups recent tool calls and sources, alongside tabs for file
previews, project changes, and generated content. File previews validate the real
path against the selected root, including any directory junctions, then enforce size
limits of 512 KiB for text and 8 MiB for images. HTTP and HTTPS links open externally.

One desktop instance per profile owns the task scheduler. The main process serializes
changes to `tasks.json`, writing a temporary file and replacing the old version.
Claiming a scheduled run advances the next due time in the same write. A missed
recurring schedule runs once at startup. An interrupted run stays marked interrupted.
Scheduled jobs create ordinary pi chats and wait for the turn to settle. They do not
auto-approve extensions, and they time out after 30 minutes.

The studio uses sandboxed frames on `safina-media://studio`. A private Electron
protocol routes a fixed list of assets and the REAL MEDIA API without a listening
socket. The main process reads built-in credentials from Electron safeStorage or the
existing environment. Imported galleries contribute JSON data and supported local
images. Code and provider settings in the chosen folder are never executed or copied.
The app keeps image originals, its own gallery and optional provider configuration
in the profile's `image-studio` directory. IndexedDB stores the history index.
Chat attachments and references are copied only when the user selects the action.

## Source map

| Path | Responsibility |
|---|---|
| `src/main/index.ts` | Electron windows, application lifecycle and IPC handlers |
| `src/main/tasks.ts`, `src/shared/tasks.ts`, `src/preload/tasks.ts` | Task scheduler, persistence and IPC |
| `src/main/media.ts`, `resources/real-media/` | Isolated image creation and gallery pages, local import and provider adapters |
| `src/main/workspace-tools.ts` | File discovery, read-only preview and Git changes |
| `src/main/pi-rpc.ts` | Find the CLI, launch child processes and handle RPC traffic |
| `src/main/session-manager.ts` | Manage active sessions, queue state, event processing and branches |
| `src/main/session-store.ts` | Read pi settings, saved sessions, branch history and usage |
| `src/main/ai-helper.ts` | Generate chat titles and suggested follow-ups |
| `src/shared/types.ts`, `src/preload/index.ts` | Typed IPC contract and `window.pi` bridge |
| `src/renderer/App.tsx`, `src/renderer/state.ts` | Handle live events and merge transcript snapshots |
| `src/renderer/drafts.ts`, `src/renderer/navigation.ts` | Keep per-chat drafts and navigation history in memory |
| `src/renderer/transcript.ts` | Group messages and work steps by user turn |
| `src/renderer/components/` | Render the sidebar, transcript, composer, settings and previews |

## Runtime and controls

- `PI_BIN` overrides CLI discovery. Otherwise Safina checks `PATH` and the Windows
  fallback at `~/.pi/agent/bin/pi.cmd`.
- `PI_CODING_AGENT_DIR` overrides the default `~/.pi/agent` directory.
  `PI_CODING_AGENT_SESSION_DIR` overrides the saved sessions directory.
- `npm run dev` sets `PI_STUDIO_DEV=1` for Electron and loads the Vite renderer at
  `http://localhost:5273`. Packaged builds load `dist/renderer/index.html`.
- The default send key is `Enter`. Use `Shift+Enter` for a new line. Settings can change
  sending to `Ctrl+Enter` and the default action during a running turn.
- `Ctrl+N` opens a new chat, `Ctrl+K` toggles chat search and `Ctrl+B` toggles the sidebar.
  `Esc` dismisses open controls or stops a running reply.

See [Building Safina on Windows](BUILD.md) for tests and packaging.
