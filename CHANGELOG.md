# Changelog

All notable changes to Mensyn are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [0.2.0-beta.1] - Unreleased

The first public release, as a beta for Windows 10 and 11. The project was called Workspace until this
release. See the [release notes](docs/release-notes-v0.2.0-beta.1.md) for a short tour.

### Added

- Chat with a coordinator agent that clarifies requests, picks the project and assigns tasks. The chat has a
  Think deeply switch, can rewind to an earlier message and can search files.
- A team of six Claude Code agents by default, each in its own terminal that you can watch and type into.
  The team size and each agent's model can be changed in Settings.
- Agent cards with steps, status, context use and a waiting state, in three layouts: Detailed, Terminal and
  summary, or Terminal only.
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
- `npm run setup`: a one-command setup that asks before installing anything and is safe to run again.
- User installs run from a read-only version folder, update only from releases signed by a key in
  `allowed_signers`, keep the previous version for rollback and offer to restore the signed files if the
  core was modified. Bugs found in the core are drafted as reports for you to review and send.
- Developer installs can propose changes to Mensyn as a pull request and update from Mensyn's `main`, both
  from **Settings > Version**.
- Optional remote access from your own devices over Tailscale.
- Continuous integration on `windows-latest`.

### Security

- New installs start with remote access off and with agent terminals asking for permission before each tool
  call. The mode that skips all permission checks cannot be selected.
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

[0.2.0-beta.1]: https://github.com/LostGate/mensyn/releases/tag/v0.2.0-beta.1
