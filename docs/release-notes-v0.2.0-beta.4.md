# Mensyn v0.2.0-beta.4

A fix release for 0.2.0-beta.3. If you already have Mensyn, the sidebar offers the update; click
**Update**. New users can download `Mensyn-Setup.exe` from the assets below.

## Fixed

- The `reference` and `video` commands crashed on start with a syntax error in 0.2.0-beta.3.
- After a restart, coordinator chats no longer fall into a loop of closing and reopening.
- Agents with an open task are no longer reset at night or when they switch tasks; if one is reset, its
  coordinator is told at once.
- User installs no longer start the nightly full test run.

## Added

- An agent that has an open task and stays idle for 15 minutes is reported to its coordinator.

## Changed

- The code of conduct now says that **Report content** goes to GitHub's staff; there is no separate
  private channel to the maintainers.
- Releases are checked with the same typecheck and lint steps as CI before they are tagged.

## Install

The installer is not code-signed yet. When Windows shows **Windows protected your PC**, click **More info**,
then **Run anyway**. If Smart App Control blocks it, run the one-line user install instead:

```powershell
$env:MENSYN_KIND = "user"; irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

The full list of changes is in [`CHANGELOG.md`](../CHANGELOG.md).
