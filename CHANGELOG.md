# Changelog

All notable changes to Mensyn are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [0.2.0-beta.6] - 2026-12-12

A maintenance release for 0.2.0-beta.5 with no change in the app. See the
[release notes](docs/release-notes-v0.2.0-beta.6.md).

### Fixed

- The Claude Code version-switch test copies `node.exe` instead of hard-linking it, so it passes on
  GitHub's Windows runner.
- The shutdown simulation test waits for each step instead of relying on fixed timings.

## [0.2.0-beta.5] - 2026-12-11

A fix release for 0.2.0-beta.4. See the [release notes](docs/release-notes-v0.2.0-beta.5.md).

### Fixed

- On a PC with Smart App Control turned on, a desktop update no longer leaves the app unable to open: if
  the new desktop app does not start, the working one is kept and the update waits a day.
- The desktop app is back on an Electron version that Smart App Control does not block.
- An idle agent with an open task no longer shows as busy; its card says the task is open and not started.
- After an update, "The update is finished" no longer appears as an agent's task title.
- A project coordinator or agent terminal whose saved session cannot be resumed no longer restarts in an
  endless loop: it opens a new session, and after three failed starts in five minutes it stops and tells
  the general coordinator.

### Added

- A coordinator can close a task that finished without being submitted, with your approval and a reason.
  It is warned when a task looks finished but was never submitted.
- The daily update check can be turned off with `WORKSPACE_UPDATE_CHECK=off` in `.env`.
- [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md) and [`PRIVACY.md`](PRIVACY.md).

### Changed

- The test suite passes on GitHub's Windows runners, where the temp folder is a short (8.3) path.

## [0.2.0-beta.4] - 2026-12-11

A fix release for 0.2.0-beta.3. See the [release notes](docs/release-notes-v0.2.0-beta.4.md).

### Fixed

- The `reference` and `video` commands crashed on start with a syntax error in 0.2.0-beta.3.
- After a restart, coordinator chats no longer fall into a loop of closing and reopening.
- Agents with an open task are no longer reset at night or when they switch tasks; if one is reset, its
  coordinator is told at once.
- User installs no longer start the nightly full test run.

### Added

- An agent that has an open task and stays idle for 15 minutes is reported to its coordinator.

### Changed

- The code of conduct now says that **Report content** goes to GitHub's staff; there is no separate
  private channel to the maintainers.
- Releases are checked with the same typecheck and lint steps as CI before they are tagged.

## [0.2.0-beta.3] - 2026-12-09

The first public release, as a beta for Windows 10 and 11. The project was called Workspace until this
release. See the [release notes](docs/release-notes-v0.2.0-beta.3.md) for a short tour.

0.2.0-beta.1 and 0.2.0-beta.2 were internal test builds of the installer and the update path. They were
never published, so this list covers everything since 0.1.0.

### Added

- Chat with a coordinator agent that clarifies requests, picks the project and assigns tasks. The chat has a
  Think deeply switch, can rewind to an earlier message and can search files.
- A team of six Claude Code agents by default, each in its own terminal that you can watch and type into.
  The team size and each agent's model can be changed in Settings.
- Agent cards with steps, status, context use and a waiting state, in three layouts: Detailed, Terminal and
  summary, or Terminal only.
- Click an agent card to open it as a larger window: its context use, task, steps and branch on the left,
  its terminal on the right. Cards keep their shape while the team panel is resized.
- Agent terminals can use MCP servers from your own Claude Code setup: list the ones to share in
  `data\config\team-mcp.json`.
- `work open` and `work land`: every task on its own branch and worktree, rebased, tested and merged in one
  step, with a lock so lands run one at a time.
- Approval cards for work judged by taste, with a preview, before-and-after images, the rationale and the
  alternatives. Approve, Request changes or Reject from the Home inbox, which also collects result cards.
- Risk levels 0 to 2: pushing, publishing, spending money and deleting files always wait for your approval.
- `throttle`: a machine-wide queue for heavy jobs that runs them at low priority.
- Project memory in each project's `.memory\` folder, and a Brain page to read, edit and restore the shared
  rules, playbooks and memory files.
- Home, To-dos, Files, Deliverables, References and Usage pages, roadmap stages with a project progress
  chart, and token history on the Usage page.
- CLI tools for agents and people: `work`, `task`, `approval`, `throttle`, `team`, `queue`, `todo`,
  `roadmap`, `knowledge`, `reference`, `doc`, `cad`, `eda` and `printer`.
- A frameless Electron desktop app with an integrated title bar, a live CPU and GPU indicator and optional
  start at sign-in.
- Light, Dark, OLED Black, Night Blue, Paper and High Contrast themes.
- English interface, with Turkish as a selectable language.
- `Mensyn-Setup.exe`, built with Inno Setup: installs the missing prerequisites from their official sources
  and a signed release as a user install, with an entry in **Installed apps** for uninstalling.
- One-line installs in PowerShell: a developer install (`git clone`) and a user install for PCs where Smart
  App Control blocks the exe. An offline fallback kit can be built next to the installer.
- An offline update kit (`npm run update-kit`) that moves an installer-based install to a newer signed
  release without GitHub. A failed update rolls back to the previous version by itself.
- `npm run setup`: a one-command setup that asks before installing anything and is safe to run again.
- A setup checklist on the home screen of a new install: Claude sign-in, folder trust, the coordinator and
  the agent terminals, each with its live status. A stuck step gets one sentence and one button; the card
  closes once everything is ready and can be shown again from Settings > Team.
- User installs run from a read-only version folder, update only from releases signed by a key in
  `allowed_signers`, keep the previous version for rollback and offer to restore the signed files if the
  core was modified. Bugs found in the core are drafted as reports for you to review and send.
- Developer installs can propose changes to Mensyn as a pull request and update from Mensyn's `main`, both
  from **Settings > Version**.
- Optional remote access from your own devices over Tailscale.
- Continuous integration on `windows-latest`.

### Security

- New installs start with remote access off. Agent terminals may read and edit files inside the Mensyn
  folder, run tests and make local git commits without asking; pushing, deleting, installing packages,
  network access and every other tool call ask first. The mode that skips all permission checks cannot be
  selected.
- The installer asks once whether Claude Code may trust the Mensyn folder, so agent terminals do not each
  ask "Do you trust the files in this folder?". It writes only that folder to Claude Code's settings and
  keeps a backup of the file.
- The web interface and its WebSockets bind only to `127.0.0.1`; the API rejects cross-site requests and
  unexpected `Host` headers.
- File routes refuse to serve keys and other secrets from the data folder.

### Known limitations

- Windows 10 and 11 only.
- `Mensyn-Setup.exe` is not code-signed yet, so Windows shows an "unknown publisher" warning. Smart App
  Control may block it; use the one-line user install instead.
- The local API has no login: any program running under your account can call it (see
  [`SECURITY.md`](SECURITY.md)).
- Several agents working at once use your Claude plan's limits quickly; a Max plan is recommended.

## [0.1.0] - 2026-09-26

Internal milestone under the name Workspace. It was never published.

[0.2.0-beta.4]: https://github.com/LostGate/mensyn/releases/tag/v0.2.0-beta.4
[0.2.0-beta.3]: https://github.com/LostGate/mensyn/releases/tag/v0.2.0-beta.3
