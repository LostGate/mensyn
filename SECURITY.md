# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Describe the problem, the version or commit you tested, and the steps to reproduce it.

The report opens a private advisory that only you and the maintainers can see. Please do not open a public
issue, pull request or discussion for a vulnerability until a fix is released.

A useful report includes:

- what an attacker can do and what they need first (another site open in the browser, a process on the
  same PC, a device on the same Tailscale network, and so on)
- the smallest steps or proof of concept that show it
- the settings involved, such as `WORKSPACE_REMOTE_ACCESS` and `WORKSPACE_PERMISSION_MODE`

Fixes are released as a new version, and the advisory credits you unless you ask not to be named.

## Supported versions

Only the latest release receives security fixes.

## Scope

In scope is the code in this repository: the coordinator service, the local web interface and its API, the
desktop app, the CLI tools and the install and update scripts.

Out of scope:

- Claude Code and other Anthropic software. Report those to Anthropic.
- Problems that need an attacker who already controls your Windows account.
- Risks that come from settings you chose yourself, such as running agents in `auto` permission mode or
  sharing your Tailscale network with other people.

## Design and known limits

Mensyn is a single-user desktop program, and some behavior that looks like a weakness is part of that
design.

- The web interface and its WebSockets listen only on `127.0.0.1`. The API rejects cross-site requests and
  requests with an unexpected `Host` header.
- The local API has no login. Any program running under your account on the same PC can call it. This is a
  known limit of the single-user design; a report that shows a way around it from outside the PC, or from
  another user account, is in scope.
- Remote access over Tailscale is off in a new install. When you turn it on, only devices on your own tailnet
  can connect.
- In a new install, agent terminals may read and edit files inside the Mensyn folder, run tests and make
  local git commits without asking; every other tool call, such as pushing, deleting files, installing
  packages or network access, asks first. The mode that skips all permission checks cannot be selected.
- Folder trust for Claude Code is written only for the Mensyn folder, and only when you agree to it in the
  installer or the setup.
- Agents work in git worktrees, and pushing, publishing, spending money and deleting files require your
  approval. These rules guide the agents; they are not a sandbox. An agent runs with your Windows
  permissions, so treat the permission mode as the real boundary.
