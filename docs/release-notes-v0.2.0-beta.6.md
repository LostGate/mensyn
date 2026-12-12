# Mensyn v0.2.0-beta.6

A maintenance release for 0.2.0-beta.5. It changes nothing you see in the app; it fixes two tests that failed
on GitHub's Windows runner, so the public CI checks pass again. If you already have Mensyn, the sidebar
offers the update; click **Update**. New users can download `Mensyn-Setup.exe` from the assets below.

## Fixed

- The Claude Code version-switch test copies `node.exe` instead of hard-linking it, so it passes on
  GitHub's Windows runner.
- The shutdown simulation test waits for each step instead of relying on fixed timings.

## Install

The installer is not code-signed yet. When Windows shows **Windows protected your PC**, click **More info**,
then **Run anyway**. If Smart App Control blocks it, run the one-line user install instead:

```powershell
$env:MENSYN_KIND = "user"; irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

The full list of changes is in [`CHANGELOG.md`](../CHANGELOG.md).
