# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Safine serves two primary audiences with equal priority:

- **pi builders and individual developers** who already use the local `pi` CLI in project folders for coding, planning, and task execution.
- **Independent content creators** who use `pi` for writing and planning and need to produce images and videos from prompts and scripts.

Both audiences work as individuals on their own desktop (macOS or Windows). Safine has no account, hosted workspace, or team collaboration layer; the product is built around one person's local setup.

## Product Purpose

Safine is a local-first desktop workbench and creation studio for the `pi` coding agent. It lets a user keep project chats and saved pi sessions in reach, organize work on a task board and schedules, inspect project files and Git changes, and then create images and videos through providers the user configures — all from one desktop app.

Success is a complete local workflow: a user can carry project context from a chat or task through to a finished image or video deliverable while remaining in control of where projects, media, and credentials live. Safine does not require a Safine-hosted account or backend. "Local-first" does not mean offline: model inference and media generation use the user's own local `pi` setup and external providers, and those providers may receive prompts, references, and file contents.

## Positioning

The local-first desktop app that combines a `pi` workbench with an image and video creation studio. Safine runs the user's own `pi` CLI for chat, tasks, and text planning while reusing the local pi sessions, models, and credentials. Projects, prompts, media, and outputs stay in the user's Safine profile, and media generation goes through the user's own image and video provider accounts.

The combination is the differentiator: a neighboring chat client, standalone image/video generator, or IDE would have to add the other half of the workflow and the same local integration. Safine is explicitly not a hosted service, an account-based team product, or a replacement code editor/IDE.

## Operating Context

- The product ships as a desktop application for macOS 12+ (Apple Silicon and Intel) and Windows 10/11 x64. The marketing site is a separate static site in `site/`.
- Chat and task execution require a working `pi` CLI, found on `PATH` or supplied through `PI_BIN`. A chat starts `pi` in the folder chosen for that conversation; saved pi sessions live in the pi agent directory (`~/.pi/agent` by default, overrideable with `PI_CODING_AGENT_DIR`).
- The user's pi setup supplies chat models and saved sessions. Safine can also store provider keys in Settings and injects them only into the pi processes it launches; it does not rewrite pi's login state.
- Image generation uses Ark or an OpenAI-compatible image endpoint. Video generation uses Seedance, Wan, or MiniMax, configured separately. Provider keys are stored with OS encryption or supplied through environment variables.
- Image studio and video studio data lives in the Safine Electron profile (`image-studio/`, `video-studio/`). The image gallery, original files, video projects, and media library are local and are not part of the app package.
- Local MP4 and subtitle export uses FFmpeg and FFprobe. Windows builds bundle both; macOS requires system binaries or explicit `FFMPEG_PATH` / `FFPROBE_PATH`.
- Task schedules run on local time and fire only while Safine is running and the machine is awake. A missed recurring run fires once at the next startup; an interrupted run is marked interrupted. Scheduled runs time out after 30 minutes, with up to three concurrent scheduled runs.
- Several features depend on network access and user-owned providers. Safine's own AI helpers (chat titles and suggested follow-ups) also go through pi. Cost figures in the UI are estimates; remote jobs may keep running and be billed after Safine stops polling.
- Building from source needs Node.js 22.12+; that requirement does not apply to using a packaged build.

## Capabilities and Constraints

**Workbench**

- Project and standalone chats backed by local `pi`: streaming replies, expandable thinking/tool work logs, message editing, branching, cloning, conversation export, image attachments, and turn navigation.
- Workspace tools: `@` file references, read-only file previews, Git change inspection, and opening the current folder in the external editor or terminal. Preview limits are 512 KiB for text and 8 MiB for images.
- Task board with five states (planned, todo, doing, review, done), acceptance checklists, feedback on reruns, and up to the last 10 runs per task. One-off, daily, and weekly schedules are supported.
- Browse the models and thinking levels pi reports, search by name or ID, manage text-provider keys in Settings, and browse the pi package catalog.
- Keyboard shortcuts for the main workflow, light/dark appearance, and a customizable compact sidebar.

**Creation studio**

- Image studio: generate from a prompt with up to four references; choose model, aspect ratio, resolution, and count; batch variations; compare and zoom; download originals; save to a searchable local gallery with tags, sorting, and favourites; reuse images as references, new generations, or chat attachments. A default image model and a per-run spend cap are configurable.
- Video studio: create projects and episodes; plan scripts and shots with the selected pi model; manage reusable characters, scenes, and props; build storyboard shots and takes with text-to-video, first-frame, first/last-frame, and multi-reference modes; arrange and trim clips; add voice, music, and subtitles; export MP4, SRT, ASS, or a Jianying draft. Seedance, Wan, and MiniMax are supported with separate keys and per-step instructions.
- Video export and some generation flows depend on FFmpeg or remote providers. Jianying drafts target the plaintext format of Jianying Professional 5.9; other versions should use MP4 and subtitles.

**Constraints and boundaries**

- Local-first by default: no Safine-hosted account, backend, sync, or team workspace. User files, projects, media, and keys remain under the user's control; calls to external providers are explicit parts of the configured workflow.
- `pi` remains responsible for agent behavior. Safine integrates through pi's RPC and session files, and changes to pi's own behavior belong upstream. In-app code editing/IDE replacement is out of scope.
- Supported platforms are macOS 12+ (Apple Silicon/Intel) and Windows 10/11 x64. Builds are currently unsigned; automatic updates are not enabled. The project is MIT-licensed; integrated REAL MEDIA code is Apache-2.0 with its notice retained.
- The renderer is sandboxed; IPC handlers validate the sender; image/video frames use private protocols and sandboxed frames without the preload bridge; file previews and imports enforce workspace containment. Keys are not written to renderer storage, and status responses expose only stored/unavailable/none.
- Upgrading from earlier `Safina` builds performs a one-time migration of tasks, studio projects, and encrypted keys without overwriting existing Safine data. The image gallery's browser-side history index is tied to the old origin and starts fresh; original files remain on disk.
- Current gaps/open decisions: no formal accessibility standard, no quantified success metrics or analytics targets, and no commitment yet for code signing, notarization, or automatic updates.

## Brand Commitments

- Product name: **Safine**. The earlier name **Safina** appears only for migration compatibility; new user-facing work should use Safine.
- Both English and Simplified Chinese are required product languages, including the interfaces and their manuals.
- Existing brand assets are the app icon (`build/icon.png`, `build/icon.ico`) and the logo/wordmark/mark images under `src/renderer/assets/`.
- Existing public copy (README, `docs/SAFINE-ZH.md`, `site/index.html`) is practical and explicit about requirements, providers, and limitations. No locked tagline or formal tone-of-voice guide has been confirmed.
- Do not change the product name, supported languages, or branding assets without user confirmation.

## Evidence on Hand

- Product documentation: `README.md`, `docs/SAFINE-ZH.md`, `docs/ARCHITECTURE.md`, `docs/PI-INTEGRATION.md`, `docs/MODEL-THINKING.md`, `CONTRIBUTING.md`, `SECURITY.md`.
- Real screenshots used on the site: `site/safine-home.png`, `site/safine-chat.png`, `site/safine-tasks.png`, `site/safine-create.png`, `site/safine-video.png`. According to `site/README.md`, these are captured from the UI regression fixtures with synthetic data; they demonstrate capability, not real customer usage.
- Brand and design assets: `build/icon.png`, `build/icon.ico`, `src/renderer/assets/logo*.png`, `docs/design/assets/`.
- Verification coverage: unit/integration suites under `tests/` cover pi RPC/session contracts, tasks, workspace safety, profile migration, media and video pipelines; the Electron UI regression suite covers chat, sidebar, workbench, task board, image studio, and video studio.
- Design artifacts: `docs/design/` contains internal UI drafts, including an onboarding concept and preview images. These are not evidence of a shipped onboarding flow.
- Absent evidence, not to be fabricated: user research, testimonials, case studies, press coverage, pricing, benchmarks, install counts, retention data, or real customer screenshots. There is no real-user content or customer logo set in the repository.

## Product Principles

1. **Local-first ownership.** Keep the agent in the user's pi setup, projects and media in the local Safine profile, and keys under OS encryption or the environment. Do not introduce a hosted account or backend without an explicit product decision.
2. **pi remains the agent layer.** Reuse pi's sessions, models, thinking levels, and credentials through supported integration points. Do not fork or silently change pi's behavior; improvements there belong upstream.
3. **Two paths, one product.** Workbench work and creation studio work are continuous: project context, prompts, references, assets, and outputs should move between chats, tasks, image studio, and video studio without requiring a separate tool.
4. **The user decides and pays.** Make provider choice, spend caps, external data sharing, and local file changes explicit. Keep the user's tools and accounts interoperable rather than trapping work in Safine.

## Accessibility & Inclusion

No formal accessibility standard has been established (open decision). Current product practices include keyboard shortcuts for core navigation, keyboard-navigable menus and panels in several surfaces, following the operating system's reduced-motion preference in some effects, light and dark appearance options, and bilingual English/Simplified Chinese interfaces and manuals. These are current features, not a claim of WCAG compliance. Adopting a formal standard such as WCAG 2.1 AA is undecided.
