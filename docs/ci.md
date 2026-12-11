# Continuous integration

`.github/workflows/ci.yml` runs on `windows-latest` with Node 24 for every push to `main`, every pull request and on manual dispatch. It needs no secrets.

Steps, in order: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` (all three vitest projects: `genel`, the slow end-to-end `uctan-uca` and the serial `sirali` Windows process tests), `npm run build:web`. npm downloads are cached by `actions/setup-node`. The job times out after 75 minutes (the test step alone takes about 17 minutes on a 16-thread machine); each step has its own limit.

The runner gets a throwaway git identity (`ci`, `ci@example.invalid`) because many tests create temporary repositories and commit to them. `ELECTRON_SKIP_BINARY_DOWNLOAD=1` is set because no test starts Electron.

## Where each vitest project runs

| Project     | What it holds                                                                                        | `work land` full run (core file changed) | `work land` incremental run (`--changed`) | Nightly full run (03:00–07:00) and CI |
| ----------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------- | ------------------------------------- |
| `genel`     | everything else                                                                                      | yes                                      | tests that depend on the changed files    | yes                                   |
| `uctan-uca` | slow end-to-end tests: real git repositories, child processes, the `tsx` CLIs (20 s to 8 min a file) | no                                       | tests that depend on the changed files    | yes                                   |
| `sirali`    | Windows process, timing and file-lock tests, one worker in order                                     | no                                       | no                                        | yes                                   |

The lists live in `vitest.config.mts` (`UCTAN_UCA`, `SIRALI`); `scripts/test-slot.mjs` picks the projects for a land. In an incremental run a changed prompt `.md` under `packages/prompts/` also runs the tests of the modules that read it at runtime (`scripts/changed-readers.mjs`).

### Tests moved out of the land's full run (2026-12-05)

They were 85% of the `genel` project's test time; the land's full test step took about 18 minutes. Each still runs in every nightly full run and on CI, and in a land whenever a file it depends on changes.

| Test file                                              | Time in a full run (16 threads, under load) |
| ------------------------------------------------------ | ------------------------------------------- |
| `packages/nazik/throttle.test.ts`                      | 474 s                                       |
| `apps/coordinator/src/work.test.ts`                    | 271 s                                       |
| `apps/coordinator/src/approval.test.ts`                | 256 s                                       |
| `apps/coordinator/src/pipeline/decide.test.ts`         | 220 s                                       |
| `apps/coordinator/src/fast-merge.test.ts`              | 207 s                                       |
| `apps/coordinator/src/pipeline/fast-path-flow.test.ts` | 122 s                                       |
| `apps/coordinator/src/land-lock.test.ts`               | 103 s                                       |
| `apps/coordinator/src/land-test-count.test.ts`         | 69 s                                        |
| `apps/coordinator/src/team/claude-version-e2e.test.ts` | 42 s                                        |
| `scripts/language-switch.test.mjs`                     | 37 s                                        |
| `apps/coordinator/src/pipeline/commands.test.ts`       | 31 s                                        |
| `apps/coordinator/src/team-check.test.ts`              | 31 s                                        |
| `scripts/language-switch-2.test.mjs`                   | 22 s                                        |

## Tests that skip on CI

No test is deleted or turned off for CI. A few tests check something that exists only on the owner's machine; each one carries its own condition and skips itself when that thing is missing.

| Test                                                                      | Condition                                                               | Why it skips on a CI runner                                                                                       |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `apps/coordinator/src/team/profile-prompt.test.ts` › live profile file    | the profile file exists under `WORKSPACE_ROOT` (default `C:\Workspace`) | checks the owner's live installation; the runner has none                                                         |
| `apps/coordinator/src/startup.test.ts`                                    | `WS_STARTUP_TEST=1`                                                     | opt-in end-to-end startup test: builds the web app, starts the services and counts visible windows on the desktop |
| `packages/nazik/throttle.test.ts` › CAD job in the GPU queue              | Blender at `BLENDER_PATH` (or the default install path) exists          | needs a local Blender install                                                                                     |
| `apps/coordinator/src/video/video.test.ts` › real file                    | `ffmpeg` on `PATH`                                                      | needs ffmpeg; runs if the runner image has it                                                                     |
| `apps/web/src/lib/thumbnail-server.test.ts` › video frame                 | `ffmpeg` on `PATH`                                                      | same as above                                                                                                     |
| `packages/belge/rapor/rapor.test.ts`, `packages/cad/cad-yardimci.test.ts` | `python` on `PATH`                                                      | need Python (standard library only); `windows-latest` ships Python, so they normally run                          |

Tests that involve a Claude sign-in, Tailscale or the network use fakes (fake `claude.exe`, fake `tailscale status` output, mocked `fetch`) and run on CI unchanged. The `runIf(win32)` / `skipIf(!windows)` tests are Windows end-to-end tests; they run on `windows-latest`.

## Running the same steps locally

Clone into a fresh folder and run the steps above in order with `CI=true`. To check that tests do not reach the network, run `npm test` with `NODE_USE_ENV_PROXY=1 HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 NO_PROXY=127.0.0.1,localhost,::1`.

## Release build

`.github/workflows/release.yml` runs on a pushed `v*` tag (or by hand with a tag). On `windows-latest` it builds `Mensyn-Setup.exe` with `npm run installer -- --tag <tag>`, which stops unless the tag is signed with a key in `allowed_signers`, and uploads the unsigned installer as a workflow artifact. When the repository has the `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG` and `SIGNPATH_POLICY_SLUG` variables and the `SIGNPATH_API_TOKEN` secret, a second job submits that artifact to SignPath, waits for the manual approval, checks the Authenticode signature and uploads the signed installer with its SHA-256 file. The workflow never creates or edits a GitHub release. See [`CODE_SIGNING_POLICY.md`](../CODE_SIGNING_POLICY.md).
