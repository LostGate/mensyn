# Mensyn v0.2.0-beta.1

The first public release of Mensyn, a free and open-source Windows app that runs a team of Claude Code
agents for you. You describe the work in a chat; a coordinator splits it across the agents, each on its own
branch, and you approve what comes back.

This is a beta. Expect rough edges, and please [report what breaks](https://github.com/LostGate/mensyn/issues/new/choose).

## Install

- **Installer:** download `Mensyn-Setup.exe` from the assets below and open it.
- **Developers:** in PowerShell, run
  `irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex`

The installer is not code-signed yet. When Windows shows **Windows protected your PC**, click **More info**,
then **Run anyway**. If Smart App Control blocks it, run the one-line user install instead:

```powershell
$env:MENSYN_KIND = "user"; irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

The [install guide](install.md) has the details.

## Before you start

- You need Windows 10 or 11 (64-bit) and a Claude plan that includes Claude Code. Several agents work at
  once, so a Max plan is strongly recommended.
- Mensyn runs Claude Code with your own sign-in. Everything the team does counts against your plan's
  five-hour and weekly limits, which you share with your own Claude chats.
- Mensyn is an independent project. It is not made, endorsed or supported by Anthropic.

## Highlights

- **A coordinator and six agents.** Chat with the coordinator; it asks what is missing and assigns the
  work. Watch every agent's Claude Code terminal live on its card, or open one full size.
- **Safe merges.** Every task gets its own branch and git worktree. `work land` rebases it onto `main`,
  runs the full test suite once and merges.
- **Approval cards.** Work you would judge by eye waits for you with a preview: approve, request changes or
  reject, on the desktop or from your phone over Tailscale.
- **Signed updates.** Installer builds take updates only from signed releases and keep the previous
  version for rollback.
- **Your setup.** Change the team size and each agent's model, pick one of six themes, and use the
  interface in English or Turkish.

## Known limitations

- Windows only.
- The installer is unsigned (see above).
- The local API has no login; any program running under your account can call it. See
  [`SECURITY.md`](../SECURITY.md).

The full list of changes is in the [changelog](../CHANGELOG.md).
