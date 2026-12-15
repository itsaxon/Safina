# pi integration contract

Safine does not implement a coding agent. It drives the local `pi` CLI and reads the
files under the pi agent directory. This page lists what Safine depends on, how each
surface is tested, and what to check when upgrading pi.

## Surfaces

| Surface | Used for | Where |
|---|---|---|
| `pi --mode rpc` | Long-lived chats: prompts, steering, queue, abort, model selection, thinking levels, stats, branches, rename, extension UI, HTML export | `src/main/pi-rpc.ts`, `src/main/session-manager.ts` |
| `pi --print --no-session --no-tools ...` | Chat titles and follow-up suggestions; video script planning/rewriting | `src/main/pi-rpc.ts`, `src/main/ai-helper.ts`, `src/main/video-writer.ts` |
| `pi --list-models` | Fallback model catalog for the desktop before an RPC session exists | `pi-rpc.ts` → `parseListModelsOutput` in `session-store.ts` |
| Installed `@earendil-works/pi-ai` package | Built-in text provider catalog (ids, display names, auth env vars, model counts) shown in Settings → Text models | `src/main/pi-provider-catalog.ts` |
| Session and settings files | Listing saved sessions, reading branches/metadata, root settings and instructions | `src/main/session-store.ts` |
| `--extension` | Correcting selected model thinking-level descriptors before a session starts; registering Safine-local custom API providers at launch | `src/main/pi-thinking.ts`, generated `<userData>/text-models/custom-providers.extension.cjs` |
| pi package commands | Browse/install/remove/update pi packages and skills | `src/main/packages.ts` |

RPC command types used by the client include `get_state`, `get_available_models`,
`get_session_stats`, `get_commands`, `prompt`, `steer`, `follow_up`, `clear_queue`,
`abort`, `set_model`, `set_thinking_level`, `compact`, `bash`, `new_session`,
`switch_session`, `set_session_name`, `get_fork_messages`, `fork`, `clone`,
`extension_ui_response` and `export_html`. pi's own
[CLI documentation](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md)
is the source of truth for payload shapes.

## Compatibility risks

- **Text fallback parsing.** `parseListModelsOutput` understands pi's tabular
  `--list-models` output, including ANSI stripping. If pi changes that table's columns,
  update the parser and its fixture tests.
- **Session file format.** Renaming a dormant session appends a versioned
  `session_info` entry directly to the JSONL file; branch and metadata readers expect
  pi's v3 shapes. Changes to the entry schema need migration coverage in
  `tests/session.test.ts`.
- **Model thinking descriptors.** `pi-thinking.ts` patches only exact built-in model
  provider/id/endpoint/thinkingLevelMap combinations and marks corrected descriptors with
  `safineThinkingPatched`. The RPC client re-applies a requested thinking level after the
  extension's `session_start` hook. Never broaden this matching to custom endpoints; if
  pi already sends the right levels, delete the corresponding rule and test.
- **RPC event shapes.** `SessionManager.reduceEvent` handles message start/update/end,
  tool execution events, queue updates, compaction, retries, extension UI requests and
  `agent_settled`. Unknown events are ignored, but renamed fields can drop content
  silently. Add or update a fixture test when pi changes an event.
- **Executable discovery.** `PI_BIN` wins; then `PATH`, the macOS login-shell PATH and
  installed-pi fallbacks. On Windows, `.cmd` shims are launched through `cmd.exe` with
  argument validation; on macOS/Linux direct executables and Node scripts are supported.
- **Text provider catalog and custom providers.** `pi-provider-catalog.ts` dynamically
  imports `builtinProviders()` and `findEnvKeys()` from the installed pi-ai package. If that
  module layout or export shape changes, Safine shows a short fallback list together with
  a catalog warning. Custom providers are persisted only under Safine's profile
  (`custom-providers.json`) and exposed to pi through a generated extension that calls
  `pi.registerProvider` with `apiKey: '$ENV'`. Secret values stay in the encrypted store
  and `piEnvironment`; explicit `--extension` paths still load under `--no-extensions`.
  Never write to `~/.pi/agent` or a global extension directory.

## Tests to run when changing or upgrading pi

```bash
npm run typecheck
npm test
npm run test:ui
```

The most relevant suites are:

- `tests/session.test.ts` — RPC request/response contracts, branches, edits, renames,
  model-list parsing, session detail.
- `tests/pi-contract.test.ts` — `get_state` reduction, `get_available_models` validation
  and field stripping, `startupState` thinking re-application only for patched models.
- `tests/thinking.test.ts` — thinking-level normalization and model catalogs.
- `tests/text-provider-config.test.ts` — provider catalog normalization, custom provider
  validation, env-var naming and generated extension output.
- `tests/pi-provider-catalog.test.ts` — reads provider metadata from a synthetic installed
  pi-ai package without depending on a real pi installation.
- `tests/preferences-ui.cjs` — Settings → Text models provider cards, encrypted keys,
  custom provider create/edit/delete and reload behavior.
- `tests/pi-thinking-native.cjs` — runs the packaged extension against a synthetic pi RPC
  provider and checks descriptors using the native extension loader.
- `tests/video-writer.test.ts` — `pi --print` planning prompts and model forwarding.

## Upgrade checklist

1. Install the new pi CLI locally and run `pi --version`, then the test suites above.
2. If the RPC or model catalog changed, update fixtures first, then the client code.
3. Remove any `pi-thinking.ts` corrections that pi now ships natively and refresh
   [MODEL-THINKING.md](MODEL-THINKING.md).
4. Check Settings → Text models still lists the new pi package's built-in providers and
   that a custom API provider's models appear after relaunching pi.
5. Check the desktop screens: model picker, extension UI, task board run, and a live
   streaming chat.
