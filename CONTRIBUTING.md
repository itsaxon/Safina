# Contributing to Safina

Thanks for helping improve Safina. Bug reports with reproduction steps and focused pull
requests are welcome.

## Scope

Safina is a local-first **pi workbench and creation studio** for macOS and Windows:

- Workbench: project chats and pi sessions, workspace previews/diffs, model and thinking
  controls, task board and schedules, pi packages.
- Creation studio: local image generation/gallery and single-shot video generation with
  a searchable local take history.

In scope: fixes and improvements to those flows, packaging, accessibility, performance,
docs and tests. Out of scope: changing pi's own agent behavior (propose that upstream in
[pi](https://github.com/earendil-works/pi)), a hosted backend/account service or an
in-app code editor/IDE replacement. If you are unsure, open an issue before writing a
large change.

## Setup

Requirements: Node.js 22.12+ and npm. Node 22.19 is what CI uses. Use the committed
`package-lock.json`; do not add a second lockfile. See [docs/BUILD-MACOS.md](docs/BUILD-MACOS.md)
and [docs/BUILD.md](docs/BUILD.md) for platform notes.

```bash
npm ci
node scripts/ensure-electron.cjs
npm run verify:release-version
npm run lint
npm run typecheck
npm test
npm run test:ui    # builds and runs Electron; needs ffmpeg for video fixtures
```

`npm run dev` starts Vite and Electron. Renderer edits hot reload; restart it after
changing `src/main` or `src/preload`.

## Architecture boundaries

- The renderer is sandboxed. `src/preload/index.ts` is bundled into one CommonJS file by
  `vite.preload.config.mts` and must only `require('electron')` and local source modules.
- New IPC channels go in `src/shared/types.ts` (or `tasks.ts` / `video.ts`), with a
  validated handler in the main process. Never bypass `handleIpc` or accept calls from a
  non-main frame. Do not expose raw Node or filesystem APIs to the renderer.
- `src/renderer/App.tsx` orchestrates state; put persistence in `storage.ts`, attachment
  and model parsing helpers in `attachments.ts`, and feature styles in the ordered files
  under `src/renderer/styles/`.
- pi-facing parsing belongs in `src/main/session-utils.ts` or `session-store.ts`, with
  tests. Read [docs/PI-INTEGRATION.md](docs/PI-INTEGRATION.md) before changing RPC shapes,
  model thinking rules or session disk formats.
- Image-studio resources live in `resources/real-media/` (Apache-2.0). Keep its notice
  intact and do not execute code from user-selected folders.
- The main window's CSP is injected in `vite.config.ts`. Do not add remote script, frame
  or connection origins. Image/video files must use the private protocols or blob/data.

## Tests

- Unit/integration tests: `*.test.ts` compiled with `tsconfig.tests.json` and run with
  `node --test`; CJS suites cover the media server. Add fixtures for parser/contract
  changes.
- UI tests: `tests/ui.cjs`, `home-layout.cjs`, `activity-ui.cjs`, `sidebar-ui.cjs`,
  `thinking-ui.cjs`, `preferences-ui.cjs`, `models-ui.cjs`, `workbench.cjs`,
  `tasks-ui.cjs`, `media-ui.cjs`, `video-ui.cjs`, and `preload-smoke.cjs`. They load
  the production build with a fake preload bridge; screenshots go to
  `.test-build/ui/`. Use the existing `run`/`until` helpers and avoid asserting layout
  immediately after a state change — wait for the rendered condition.
- `pi-thinking-native.cjs` exercises the external extension file against a synthetic pi.
- Do not weaken security tests (CSP, IPC validation, path containment, protocol isolation)
  to make a test pass.

## Commits and pull requests

- Keep commits focused and use a clear prefix such as `feat:`, `fix:`, `test:`,
  `docs:`, `ci:` or `refactor:`.
- Update docs and tests with behavior changes. Add a note for user-data or profile changes.
- Run `npm run verify:release-version`, `npm run lint`, `npm run typecheck`, `npm test`
  before opening a PR. CI also runs the UI suite on macOS.
- UI verification screenshots in PRs are appreciated for visible changes.
- Never include keys, session dumps, local gallery media or personal paths in commits.

## Releasing (maintainers)

1. Update `package.json` and `package-lock.json` together, plus the heading of
   `docs/SAFINA-ZH.md` and any screenshots or docs that mention the version.
2. Run `npm run verify:release-version` and the full checks.
3. Commit, push `main`, then push a tag `v<version>`. The Release workflow verifies the
   tag, builds Windows installers and arm64/x64 unsigned macOS DMGs, checks the expected
   artifacts and publishes them together. Local builds pass `--publish never`.
4. Signing/notarization is a separate future step; do not upload hand-built artifacts to a
   tagged release.
