# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

**Status:** Mensyn is applying for code signing through the SignPath Foundation open-source program. Until a release says it is
signed, `Mensyn-Setup.exe` is unsigned (all releases up to and including v0.2.0-beta.4 are unsigned).

## What is signed

- `Mensyn-Setup.exe`, the Windows installer attached to each GitHub release.

Only files built from this repository's source code are signed. A file is submitted for signing only when:

1. it was built by the [release build workflow](.github/workflows/release.yml) on a GitHub-hosted runner,
   from a version tag in this repository;
2. that tag is signed with a key listed in [`allowed_signers`](allowed_signers) (the build stops otherwise);
3. an approver has approved the signing request for that release by hand in SignPath.

Programs that Mensyn installs or starts but does not build are not signed by this project. They come from
their own publishers: Node.js, Git for Windows, Claude Code (Anthropic) and Electron.

## Team roles

- Committers and reviewers: [maintainers](https://github.com/LostGate) of this repository
- Approvers: [repository owner](https://github.com/LostGate)

Rules the team follows:

- Every change from someone who is not a committer (for example a pull request) is reviewed by a committer
  before it is merged.
- Every signing request is approved by hand by an approver. Nothing is signed automatically.
- Every team member uses multi-factor authentication for GitHub and for SignPath.

## Privacy policy

Mensyn sends no telemetry or usage data. Every network connection it makes, and how to turn the automatic
one off, is listed in the [privacy policy](PRIVACY.md).

## Installing and uninstalling

The installer says on its first page which programs it installs (Node.js, Git, Claude Code) and lists each
step while it runs. Mensyn can be removed from **Settings > Apps > Installed apps** in Windows; see
[`docs/install.md`](docs/install.md) for what is removed and what is kept.

## Reporting a problem

If you think a signed file is malicious or was not built from this repository, report it privately as
described in [`SECURITY.md`](SECURITY.md).
