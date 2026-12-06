# Changelog

All notable changes to Workspace are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [0.1.0] - Unreleased

The first public release.

### Added

- Chat with a coordinator agent that clarifies requests, picks the project and assigns tasks.
- A team of six Claude Code agents by default, each in its own terminal that you can watch and type into,
  with live task cards showing steps, status and context use.
- `work open` and `work land`: every task on its own branch and worktree, rebased, tested and merged in one
  step, with a lock so lands run one at a time.
- Approval cards for work judged by taste, with a preview, before-and-after images, the rationale and the
  alternatives. Approve, Request changes or Reject from the Home page.
- Risk levels 0 to 2: pushing, publishing, spending money and deleting files always wait for your approval.
- `throttle`: a machine-wide queue for heavy jobs that runs them at low priority.
- Project memory in each project's `.memory\` folder and a shared knowledge base with working rules and
  playbooks.
- Home, To-dos, Files, Deliverables, References and Usage pages.
- CLI tools for agents and people: `work`, `task`, `approval`, `throttle`, `team`, `queue`, `todo`,
  `roadmap`, `knowledge`, `reference`, `doc`, `cad`, `eda` and `printer`.
- Electron desktop app with optional start at sign-in.
- Optional remote access from your own devices over Tailscale.
- English interface, with Turkish as a selectable language.
- `npm run setup` for installation on Windows.
- Continuous integration on `windows-latest`.

### Security

- New installs start with remote access off and with agent terminals asking for permission before each tool
  call. The mode that skips all permission checks cannot be selected.
- The web interface and its WebSockets bind only to `127.0.0.1`; the API rejects cross-site requests and
  unexpected `Host` headers.
- File routes refuse to serve keys and other secrets from the data folder.

### Known limitations

- Windows 10 and 11 only.
- The local API has no login: any program running under your account can call it (see
  [`SECURITY.md`](SECURITY.md)).
- Several agents working at once use your Claude plan's limits quickly; a Max plan is recommended.
