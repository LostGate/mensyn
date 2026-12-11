# Third-party notices

Mensyn's own code is licensed under the [Apache License 2.0](LICENSE). This file lists the
third-party components it ships with, downloads or calls, and the terms each one comes with.

Apart from the Geist typeface below, this repository and the Mensyn install packages contain no
third-party code, binaries or models (the Windows installer exe also carries the Inno Setup runtime, see section 5). npm packages are installed from the npm registry by `npm ci`
during setup, models are downloaded on first use, and external programs are installed by the user.
Each of those keeps its own license, and its license text ships with it (for npm packages, inside
`node_modules/<package>`).

## 1. Included in this repository

| Component                                                                        | Files                                    | License                                                                                                                                                                |
| -------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Geist typeface, Copyright (c) 2023 Vercel, in collaboration with basement.studio | `apps/desktop/ikon/Geist-Variable.woff2` | SIL Open Font License 1.1, full text in `apps/desktop/ikon/Geist-OFL.txt`. The Mensyn logos in `apps/desktop/ikon/marka/` use Geist glyph outlines converted to paths. |

All other images in this repository (the Mensyn mark and app icons, the screenshots and diagrams in
`docs/images/`, and the agent faces, which are drawn in code by `apps/web/src/components/face/`) are original
work of the Mensyn authors under the Apache License 2.0. The mark (a coordinator dot inside a ring of six
dots) is drawn in code by `apps/desktop/ikon/ikon_uret.py`. The repository contains no audio files,
3D models or Anthropic logos.

## 2. Downloaded at run time

| Component                                                                                                                 | How it arrives                                                                                                                    | License                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Silero VAD v5 (`silero_vad_v5.onnx`), Silero Team                                                                         | Served from the `@ricky0123/vad-web` npm package                                                                                  | MIT ([silero-vad](https://github.com/snakers4/silero-vad/blob/master/LICENSE)); `@ricky0123/vad-web` is ISC on npm and MIT in its GitHub repository                                                                                      |
| CAM++ speaker verification model (`3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`), 3D-Speaker / ModelScope | Downloaded from the [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) release on first use and checked against a fixed SHA-256 | Apache-2.0 ([3D-Speaker](https://github.com/modelscope/3D-Speaker), ModelScope card `iic/speech_campplus_sv_zh_en_16k-common_advanced`). The publisher describes the training data only as large-scale Chinese and English speaker data. |
| Interface fonts Hanken Grotesk, Source Serif 4, Geist Mono                                                                | Fetched by `next/font/google` at build time                                                                                       | SIL Open Font License 1.1                                                                                                                                                                                                                |

## 3. Claude Agent SDK and Claude Code (proprietary)

- `@anthropic-ai/claude-agent-sdk` and its platform packages, and the Claude Code CLI, are
  © Anthropic PBC, all rights reserved. Their use is subject to Anthropic's legal agreements:
  <https://code.claude.com/docs/en/legal-and-compliance>.
- They are not part of Mensyn and are not included in this repository or its install packages.
  `npm ci` downloads the SDK from npm; the user installs Claude Code.
- Each user signs in with their own Claude account and is bound by Anthropic's terms for that
  account. Mensyn runs the Claude Code binary unmodified.
- "Claude" and "Anthropic" are trademarks of Anthropic PBC. Mensyn is not affiliated with or
  endorsed by Anthropic.

## 4. npm dependencies with copyleft or unusual terms

All are installed unmodified from npm and are not redistributed by this project.

| Package                                                                                                                     | License                                                                                              | Note                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sharp` prebuilt libvips binaries: `@img/sharp-libvips-*`, `@img/sharp-win32-*`, `@img/sharp-wasm32` (via `next` → `sharp`) | LGPL-3.0-or-later (the `@img/sharp-win32-*` and `wasm32` packages: Apache-2.0 AND LGPL-3.0-or-later) | Optional, platform-specific, dynamically loaded shared libraries. Source and notices: <https://github.com/lovell/sharp-libvips>. A distribution that bundles them (for example a packaged executable) must include the LGPL text and a source offer. |
| `web-push` (`apps/coordinator`)                                                                                             | MPL-2.0                                                                                              | Used unmodified. Source: <https://github.com/web-push-libs/web-push>. A distribution that ships a modified copy must publish the changed MPL files.                                                                                                  |
| `lightningcss`, `axe-core`                                                                                                  | MPL-2.0                                                                                              | Development only.                                                                                                                                                                                                                                    |
| `jszip` (via `docx`, `exceljs`, `pptxgenjs`)                                                                                | MIT OR GPL-3.0-or-later                                                                              | Used under MIT.                                                                                                                                                                                                                                      |
| `buffers@0.1.1` (via `exceljs` → `unzipper` → `binary` → `buffers`)                                                         | None stated                                                                                          | The package publishes no license field, LICENSE file or license note, and its repository is gone. It is installed by npm, not redistributed by this project. Listed for transparency; replacing it would mean moving `exceljs` off this chain.       |
| `electron`                                                                                                                  | MIT                                                                                                  | Chromium, ffmpeg and other bundled notices are in `node_modules/electron/dist/LICENSES.chromium.html`.                                                                                                                                               |

Every other npm dependency uses a permissive license: MIT, Apache-2.0, ISC, BSD-2-Clause,
BSD-3-Clause, BlueOak-1.0.0, Unlicense, 0BSD, Zlib, CC0-1.0, Python-2.0 (development only) or
CC-BY-4.0 (`caniuse-lite` data, attribution inside the package).

## 5. Release build tools

| Component                                                                                               | Used by                                       | License                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inno Setup 6.4.1 (`innosetup` npm package, development only), Copyright Jordan Russell and Martijn Laan | `scripts/installer` builds `Mensyn-Setup.exe` | Inno Setup License (zlib/libpng style, text in `node_modules/innosetup/bin/license.txt`). The exe it builds contains the Inno Setup runtime; a distributed exe must keep Inno Setup's copyright notice and web address as they are (the runtime shows them itself). Since 6.5 the authors ask commercial users to buy a license; Mensyn is free and non-commercial. |

## 6. Python modules (installed by the user)

| Module                              | Used by                                            | License                                                                                                               |
| ----------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| pypdfium2 (PDFium)                  | `packages/belge`, `apps/desktop/ikon/ikon_uret.py` | Apache-2.0 / BSD-3-Clause; PDFium BSD-3-Clause                                                                        |
| Pillow, fontTools, numpy            | `apps/desktop/ikon/ikon_uret.py`                   | See each project's license (Pillow: MIT-CMU, fontTools: MIT, numpy: BSD-3-Clause)                                     |
| pywin32 (`win32com`, `pythoncom`)   | `packages/cad/sw.py`                               | See the pywin32 license                                                                                               |
| Blender `bpy`, `bmesh`, `mathutils` | `packages/cad`                                     | Run inside Blender (GPL). These scripts are Apache-2.0, which is compatible with GPL-3.0. Blender is not distributed. |
| KiCad `pcbnew`                      | `packages/eda`                                     | Runs inside KiCad (GPL-3.0-or-later). KiCad is not distributed.                                                       |

## 7. External programs and services (installed or used by the user)

Mensyn calls these as separate programs or services. None of them is included, and each has its
own license or terms.

- Node.js (setup downloads the official installer from nodejs.org) and Git (setup runs
  `winget install Git.Git`)
- ffmpeg / ffprobe, yt-dlp, Blender, KiCad (`kicad-cli`), ComfyUI, SolidWorks, Tailscale,
  Playwright browsers / Microsoft Edge, Microsoft Office
- ElevenLabs API (text to speech and dictation), used with the user's own API key under
  [ElevenLabs' terms](https://elevenlabs.io/terms-of-use)
