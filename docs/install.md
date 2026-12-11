# Installing Mensyn

Mensyn runs on Windows 10 and 11 (64-bit). It needs about 3 GB of free disk space, an internet connection
and a Claude plan that includes Claude Code; a Max plan is strongly recommended, because several agents
use it at once. The installer and the setup install Node.js 24, Git and Claude Code when they are missing.
Mensyn does not ship or bundle Claude Code; it uses Anthropic's official installer.

There are two kinds of install:

- A **user install** runs a signed release. The core is read-only and updates come only from signed
  releases. The installer and the one-line user install set this up.
- A **developer install** is a `git clone` of the repository. You and the team can change anything, and
  you can propose changes back to Mensyn.

**Settings > Version** shows which one you have.

## The installer

Download [`Mensyn-Setup.exe`](https://github.com/LostGate/mensyn/releases/download/v0.2.0-beta.5/Mensyn-Setup.exe)
(from the [v0.2.0-beta.5 release](https://github.com/LostGate/mensyn/releases/tag/v0.2.0-beta.5)) and open
it. It asks only for the root folder (default `C:\Mensyn`), then installs whatever is missing (Node.js 24,
Git and Claude Code, each from its official source), unpacks a signed Mensyn release as a user install,
writes your settings and adds a **Mensyn** shortcut to the Start menu. One screen asks whether Claude Code
may trust the Mensyn folder: with the box ticked, agent terminals do not each ask "Do you trust the files
in this folder?" (the setup writes only that folder to `~\.claude.json`, after a backup). The last screen
opens the Claude sign-in window and then Mensyn. Windows may ask once for administrator permission (for
Node.js and Git).

The installer is not code-signed yet, so Windows SmartScreen may show **Windows protected your PC**.
Click **More info**, then **Run anyway**. The setup log is in `<root>\data\logs\setup-<time>.log`, and
the last screen has a button that opens it.

### If Smart App Control blocks the exe

On PCs with Smart App Control turned on, Windows may block the unsigned exe outright ("Smart App Control
blocked an app"), with no **Run anyway** button. Run the same user install through Windows' own
PowerShell instead (open PowerShell from the Start menu and paste):

```powershell
$env:MENSYN_KIND = "user"; irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

It asks for the root folder (Enter = `C:\Mensyn`), offers to install the missing prerequisites, installs
the same signed version the exe would, and registers the same **Installed apps** entry. Prefer this to
turning Smart App Control off. Current Windows 11 updates can turn it back on from **Windows Security >
App & browser control** when optional diagnostic data is on; older builds need a Windows reset.

What Smart App Control checks: a program runs if Microsoft's cloud service predicts it is safe, or, when
the cloud has no answer, if it is signed with a certificate Microsoft trusts. Unknown unsigned files are
blocked ([Microsoft](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/overview)).
Node.js, Git and PowerShell are signed. The Mensyn installer and the Electron window are not, so they run
only once the cloud knows that exact file.

### If Smart App Control blocks the Mensyn window

The desktop window is Electron's `electron.exe`, which is unsigned. A newly released Electron build can be
blocked until Microsoft's cloud knows it (2026-12-11: Electron 44.4.5 ran, 44.12.2 was blocked). When an
update changes Electron on a PC with Smart App Control on, Mensyn first starts the new `electron.exe`
hidden; if it is blocked, the old one stays and the update is retried after 24 hours
(`data\logs\update.log` says so). If the window does not open after a fresh install, the same interface
works in your browser at http://127.0.0.1:4100 (or the port the setup picked).

### Removing Mensyn

**Settings > Apps > Installed apps > Mensyn > Uninstall** removes the program (`core`, the `system` link,
the shortcut and the sign-in autostart). Your `data` and `projects` folders stay where they are.

## Developer install in one line

```powershell
irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

It checks the root folder, offers to install the missing prerequisites, clones the repository into
`<root>\system` and runs the setup below. `MENSYN_ROOT` picks the root folder without asking. If the
repository cannot be reached, the script says so and stops. To try it from a local repository:

```powershell
$env:MENSYN_REPO = "C:\path\to\system"; Get-Content C:\path\to\system\scripts\get-mensyn.ps1 -Raw -Encoding UTF8 | iex
```

## Manual developer install

Mensyn keeps its code in a `system` folder inside a root folder, by default `C:\Workspace`. The root
folder must not contain spaces and must not be inside OneDrive, Desktop or Documents.

```powershell
git clone https://github.com/LostGate/mensyn.git C:\Workspace\system
cd C:\Workspace\system
npm run setup
```

The setup runs in the terminal and asks before it installs anything. In order, it:

1. Checks for Node.js 24, Git and Claude Code (and its minimum version). For a missing one it offers to
   install it from the official source: Node.js from nodejs.org, Git with winget (or from the Git for
   Windows release page when winget is missing), Claude Code with Anthropic's installer
   (`irm https://claude.ai/install.ps1 | iex`). It warns if `ANTHROPIC_API_KEY` is set.
2. Asks for the root folder. If you cloned into `<folder>\system`, it suggests `<folder>`; if you cloned
   somewhere else, it copies the last commit into `<folder>\system`.
3. Creates the `projects` and `data` folders and writes `.env`, `data\setup.json` and an owner profile. It
   picks a free port (4100, or the next free one) and asks for your name, which the team uses to address
   you. You can leave the name empty. The interface language follows your Windows display language.
4. Installs the packages, downloads the desktop app's runtime and builds the interface. This takes a few
   minutes.
5. Adds a **Mensyn** shortcut to the Start menu and asks whether Mensyn should start when you sign in
   to Windows.
6. If Claude Code is not signed in yet, opens a window running `claude`. Choose your sign-in method, sign
   in with your own Claude account in the browser, answer **Yes** if it asks about folder trust and type
   `/exit`. Mensyn never sees your password or session token; Claude Code keeps the sign-in in your user
   folder.
7. Starts Mensyn and opens the desktop app.

Running the setup again is safe: finished steps are skipped, and an existing `.env`, `setup.json`, profile
and data are never overwritten. Each run writes a log to `data\logs\setup-<time>.log`. To run it without
questions: `npm run setup -- -Kok D:\Workspace -Ad Alex -Sessiz` (`-YalnizDenetim` only checks the
prerequisites).

## Everyday start and stop

Open **Mensyn** from the Start menu. You can also start and stop it from PowerShell, inside the `system`
folder:

| What        | How                                                          |
| ----------- | ------------------------------------------------------------ |
| Start       | `powershell -ExecutionPolicy Bypass -File scripts\start.ps1` |
| Stop        | `powershell -ExecutionPolicy Bypass -File scripts\stop.ps1`  |
| Interface   | http://127.0.0.1:4100 (or the port the setup picked)         |
| Health page | http://127.0.0.1:4100/api/saglik                             |

Closing the desktop window leaves the team working in the background.

## User install and developer install

|              | User install                                                                                                           | Developer install                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| How          | From a signed release: `system` is a link to a read-only `core\vX.Y.Z` folder                                          | `git clone` of the repository into `system`                  |
| Core code    | Locked. The team cannot change it, even if you ask                                                                     | Open: you and the team can change anything                   |
| Updates      | Only releases signed by a key in [`allowed_signers`](../allowed_signers); the old version stays for one-click rollback | Live update from your local `main`                           |
| Your changes | Rules, playbooks and plugins in the layers (`extensions\overrides`, `data\knowledge\rules`, plugins)                   | Anywhere; propose them to Mensyn from **Settings > Version** |

**User install by hand**, from a release tag:

```powershell
node scripts\core-update.mjs adopt --root C:\Workspace --upstream https://github.com/LostGate/mensyn.git --tag vX.Y.Z
```

The core is protected three ways. Team terminals get a hook and permission rules that refuse writes under
`core\` and `system\`. Tracked files in the version folder are read-only. At start, hourly and before every
update, Mensyn compares the running version with its signed tag. If a file differs, Settings > Version
and the sidebar show **Core modified · Restore clean version**; one click brings back the signed files and
restarts the services. Your projects, data and settings are not touched. An update always installs a clean
copy. If the team finds a bug in the core, it writes no code: it drafts a bug report (steps, version and a
summary of recent warnings, with paths, names, e-mail addresses and keys removed) under `data\bug-reports`.
You read it in Settings > Version and decide whether to send it to the Mensyn repository.

**Developer install.** Settings > Version has two extra actions:

- **Propose to Mensyn** pushes a branch with your changes to your GitHub fork (created with `gh` if needed)
  and opens a pull request on the Mensyn repository. It asks for confirmation every time. The maintainer
  decides what is merged.
- **Update from Mensyn** fetches the Mensyn `main` and merges it into your local `main`, then runs the live
  update. If the merge conflicts, nothing changes and the team gets a task to resolve it.

Both need [GitHub CLI](https://cli.github.com/) signed in to your account (`gh auth login`).

## After installing

New installs start with careful settings: every tool call in an agent terminal asks for permission, and
remote access is off. Once you trust the setup, you can let agents edit files without asking by setting
`WORKSPACE_PERMISSION_MODE=acceptEdits` (or `auto`) in `.env`. The mode that skips all permission checks
cannot be turned on. Remote access over Tailscale is turned on with `scripts\tailscale-access.ps1`.

Some agent commands use programs that Mensyn does not install. Without them, the rest of Mensyn works as
usual.

| Program                   | Used for                                   |
| ------------------------- | ------------------------------------------ |
| Microsoft Edge (built in) | PDF output and screenshots (`doc`)         |
| Python 3                  | PDF reports (`doc`) and some CAD helpers   |
| ffmpeg                    | Video thumbnails and checks                |
| Blender                   | 3D models and renders (`cad`)              |
| KiCad                     | Electronics checks (`eda`)                 |
| Tailscale                 | Opening Mensyn from your own other devices |

The [user guide](usage.md) explains the first steps.

## Building the installer (maintainers)

```powershell
npm run installer -- --tag vX.Y.Z [--repo <repository>] [--upstream <url>] [--out <file.exe>] [--sign "<command>"]
```

User installs take updates from `--upstream` (default `https://github.com/LostGate/mensyn.git`). The tag
must be signed by a key in its own `allowed_signers` (`node scripts\release.mjs cut`). The exe carries the
history of `--repo` up to the tag, so build public installers from the clean open-source repository.

Code signing is off until a certificate exists. Then set the signing command once, with `$f` standing for
the file, for example
`setx MENSYN_SIGN_COMMAND "signtool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /a $f"`,
or pass it as `--sign`. The build signs the exe and fails if Windows does not report the signature as valid.

`--kit <folder>` also writes an offline fallback from the same tag (`mensyn.bundle`, `get-mensyn.ps1`,
`scripts\setup.ps1`, `Kur.cmd`): `Kur.cmd` runs the same user install through PowerShell, without the exe
and without a published address.
