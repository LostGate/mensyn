# Mensyn v0.2.0-beta.5

A fix release for 0.2.0-beta.4. If you already have Mensyn, the sidebar offers the update; click
**Update**. New users can download `Mensyn-Setup.exe` from the assets below.

## Fixed

- On a PC with Smart App Control turned on, a desktop update no longer leaves the app unable to open: if
  the new desktop app does not start, the working one is kept and the update waits a day.
- The desktop app is back on an Electron version that Smart App Control does not block.
- An idle agent with an open task no longer shows as busy; its card says the task is open and not started.
- After an update, "The update is finished" no longer appears as an agent's task title.
- A project coordinator or agent terminal whose saved session cannot be resumed no longer restarts in an
  endless loop: it opens a new session, and after three failed starts in five minutes it stops and tells
  the general coordinator.

## Added

- A coordinator can close a task that finished without being submitted, with your approval and a reason.
  It is warned when a task looks finished but was never submitted.
- The daily update check can be turned off with `WORKSPACE_UPDATE_CHECK=off` in `.env`.
- [`CODE_SIGNING_POLICY.md`](../CODE_SIGNING_POLICY.md) and [`PRIVACY.md`](../PRIVACY.md).

## Install

The installer is not code-signed yet. When Windows shows **Windows protected your PC**, click **More info**,
then **Run anyway**. If Smart App Control blocks it, run the one-line user install instead:

```powershell
$env:MENSYN_KIND = "user"; irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

The full list of changes is in [`CHANGELOG.md`](../CHANGELOG.md).
