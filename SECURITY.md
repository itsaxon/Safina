# Security policy

## Supported versions

Security fixes are made on `main` and included in the next tagged release. Use the latest
[GitHub Release](https://github.com/itsaxon/Safine/releases/latest).

## Reporting a vulnerability

Please do **not** open a public issue for a vulnerability. Use GitHub's private
vulnerability reporting for this repository (**Security → Report a vulnerability**). Include
affected version, reproduction steps, impact and any suggested fix. You should receive a
response as soon as the maintainer can triage it.

## Threat model

Safine is a local desktop app that runs the user's pi CLI with the user's permissions. A
chat, task or extension can read and change files and run commands in the chosen folders —
that is the product's purpose, not a vulnerability by itself. Reports are in scope when
Safine crosses a boundary the user did not authorize, for example:

- renderer-to-main IPC reachable from a non-main frame or remote content;
- script execution or network access that escapes the sandboxed media/document frames or
  the production Content-Security-Policy;
- path traversal or reading files outside the selected workspace/root via previews,
  imports, protocol handlers or video/image asset IDs;
- secret exposure (API keys in status responses, logs, renderer storage or built packages);
- code execution from a user-selected gallery or project folder.

Out of scope: model output/prompt injection inside pi, a user installing a malicious pi
extension or package, malware that already has local user privileges, and tampering with
unsigned binaries after download.

## Security design

- BrowserWindow: `contextIsolation`, no Node integration, renderer sandbox enabled, no
  navigation and no new windows. External links are restricted to http(s).
- Preload: one bundled CommonJS file requiring only Electron; no Node/FS access.
- IPC: typed channels, main-frame sender validation in every handler; studio frames have no
  preload bridge.
- Renderer CSP injected at build time (remote scripts, frames and connections are blocked;
  inline scripts remain allowed only for sandboxed generated HTML previews).
- Image/video frames use private protocols (`safine-media://studio`,
  `safine-video://library/`) with no listening socket; frame sandboxing and no Node access.
- Provider keys: Electron `safeStorage` async API, or environment variables; status
  responses expose only stored/unavailable/none. Linux's `basic_text` backend is rejected.
- File previews resolve real paths (including junctions/symlinks) against the workspace
  root and enforce 512 KiB text / 8 MiB image limits.
- Local profile migration refuses to overwrite a non-empty current profile.
- Dependencies are updated through Dependabot and CI runs lint, typecheck, unit tests and
  the Electron UI suite. Electron's install script is allowlisted.

## Release integrity

Current Windows installers and macOS DMGs are unsigned. Verify that downloads come from
this repository's Releases page, and build from source if you need to audit a binary.
Signing/notarization and automatic updates are not enabled yet.
