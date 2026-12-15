# Bundled pi runtime

Safina ships the unmodified official pi standalone runtime for the target
platform and architecture. The pinned release and SHA-256 checksums are recorded
in `build/pi-runtime.json`; the copy installed with the app comes from
<https://github.com/earendil-works/pi/releases>.

- pi is Copyright (c) 2026 Earendil Inc. and is licensed under the MIT License
  (`PI-LICENSE.txt`).
- The standalone binary is compiled with Bun. Bun's license and the notices for
  the libraries it statically links are in `BUN-LICENSE.md`.
- The standalone binary also contains pi's third-party npm dependencies. Their
  license texts are published with the upstream packages and are listed in the
  pi repository's package metadata.

The provider catalog shipped next to this notice is generated from the same pi
release by `scripts/update-pi-provider-catalog.mjs`. Do not edit the files in
the installed `pi-runtime` directory by hand.
