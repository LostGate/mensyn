# Mensyn

Mensyn is a personal AI team that runs on your own Windows PC. You describe what you want in a chat. A
coordinator agent turns it into tasks and hands them to a small team of agents, and you approve the results.
Each agent is a Claude Code session working in its own git worktree, so nothing reaches a project until its
tests pass and, for anything that depends on your taste, until you approve it.

Everything runs on your machine with your own Claude account. The interface listens only on `127.0.0.1`.

![The chat with the coordinator on the left and the team's live task cards on the right](docs/images/team.png)

## What it does

- You talk to a coordinator in plain language. It asks about anything that is missing, picks the project,
  splits the work and assigns it.
- Six agents (by default) work at the same time, each in a Claude Code terminal you can watch live. A task
  stays with one agent from the first step to the hand-over.
- Every task gets its own branch and worktree. When the agent is done, `work land` rebases the branch onto
  main, runs the test suite once and merges it.
- Work you would judge by eye (a new look, an image, a piece of writing) waits on an approval card with a
  preview, where you choose **Approve**, **Request changes** or **Reject**. Pushing, publishing, spending
  money and deleting files never happen without your explicit approval.
- Each project keeps its context in a `.memory\` folder (identity, status, technical notes, decisions), so
  the next agent picks up where the last one stopped.
- Heavy jobs such as full test runs, builds and renders go through one machine-wide queue (`throttle`) and
  run at low priority, so the PC stays usable while the team works.
- There are also pages for to-dos, deliverables, references, files and plan usage, a desktop app that
  starts from the Start menu, and optional access from your own phone or laptop over Tailscale.

![An approval card with a preview image and the Approve, Request changes and Reject buttons](docs/images/approval-card.png)

The screenshots use demo data.

## Requirements

- Windows 10 or 11, 64-bit. Mensyn does not run on macOS or Linux.
- About 3 GB of free disk space and an internet connection.
- [Git for Windows](https://git-scm.com/download/win) and [Node.js 24](https://nodejs.org/), to download
  Mensyn and run its setup.
- Claude Code. The setup checks for it and, if it is missing, offers to install it with Anthropic's official
  installer. Mensyn does not ship or bundle it.
- Your own Claude subscription. The team runs several Claude Code sessions at once, so a Max plan is
  strongly recommended; on Pro the usage limit runs out quickly. Read
  [Usage limits and cost](#usage-limits-and-cost) before you start.

## Installation

### Easiest: the installer

Download `Mensyn-Setup.exe` and open it. It asks only for the root folder (default `C:\Mensyn`), then
installs whatever is missing (Node.js 24, Git and Claude Code, each from its official source), unpacks a
signed Mensyn release as a user install (see [User install and developer install](#user-install-and-developer-install)),
writes your settings and adds a **Mensyn** shortcut to the Start menu. The last screen opens the Claude
sign-in window and then Mensyn. Windows may ask once for administrator permission (for Node.js and Git).

The installer is not code-signed yet, so Windows SmartScreen may show **Windows protected your PC**.
Click **More info**, then **Run anyway**. The setup log is in `<root>\data\logs\setup-<time>.log`, and
the last screen has a button that opens it.

To remove Mensyn: **Settings > Apps > Installed apps > Mensyn > Uninstall**. This removes the program
(`core`, the `system` link, the shortcut and the sign-in autostart). Your `data` and `projects` folders
stay where they are.

**If Smart App Control blocks the exe.** On PCs with Smart App Control turned on, Windows may block the
unsigned exe outright ("Smart App Control blocked an app"), with no **Run anyway** button. Run the same
user install through Windows' own PowerShell instead (open PowerShell from the Start menu and paste):

```powershell
$env:MENSYN_KIND = "user"; irm https://<mensyn-url>/get-mensyn.ps1 | iex
```

It asks for the root folder (Enter = `C:\Mensyn`), offers to install the missing prerequisites, installs
the same signed version the exe would, and registers the same **Installed apps** entry. Do not turn Smart
App Control off to get around this: on most Windows editions it cannot be turned back on.

Building the installer (maintainers): `npm run installer -- --tag vX.Y.Z [--repo <repository>] [--out <file.exe>] [--sign "<command>"]`.
The tag must be signed by a key in its own `allowed_signers` (`node scripts\release.mjs cut`). The exe
carries the history of `--repo` up to the tag, so build public installers from the clean open-source repository.
Code signing is off until a certificate exists. Then set the signing command once, with `$f` standing for
the file, for example
`setx MENSYN_SIGN_COMMAND "signtool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /a $f"`,
or pass it as `--sign`. The build signs the exe and fails if Windows does not report the signature as valid.
`--kit <folder>` also writes an offline fallback from the same tag (`mensyn.bundle`, `get-mensyn.ps1`,
`scripts\setup.ps1`, `Kur.cmd`): `Kur.cmd` runs the same user install through PowerShell, without the exe
and without a published address.

### Developer install in one line

```powershell
irm https://<mensyn-url>/get-mensyn.ps1 | iex
```

The address is a placeholder until the repository is published. To try it from a local repository:

```powershell
$env:MENSYN_REPO = "C:\path\to\system"; Get-Content C:\path\to\system\scripts\get-mensyn.ps1 -Raw -Encoding UTF8 | iex
```

It checks the root folder, offers to install the missing prerequisites, clones the repository into
`<root>\system` and runs the same setup as below. `MENSYN_ROOT` picks the root folder without asking.

### Manual developer install

#### 1. Get Mensyn

Mensyn keeps its code in a `system` folder inside a root folder, by default `C:\Workspace`. The root
folder must not contain spaces and must not be inside OneDrive, Desktop or Documents.

```powershell
git clone <repository-url> C:\Workspace\system
cd C:\Workspace\system
```

#### 2. Run the setup

```powershell
npm run setup
```

The setup runs in the terminal and asks before it installs anything. In order, it:

1. Checks for Node.js 24, Git and Claude Code (and its minimum version). For a missing one it offers to
   install it from the official source: Node.js from nodejs.org, Git with winget (or from the Git for Windows
   release page when winget is missing), Claude Code with
   Anthropic's installer (`irm https://claude.ai/install.ps1 | iex`). It warns if `ANTHROPIC_API_KEY` is set.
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
   in with your own Claude account in the browser, answer **Yes** to the folder trust question and type
   `/exit`. Mensyn never sees your password or session token; Claude Code keeps the sign-in in your user
   folder.
7. Starts Mensyn and opens the desktop app.

Running the setup again is safe: finished steps are skipped, and an existing `.env`, `setup.json`, profile
and data are never overwritten. Each run writes a log to `data\logs\setup-<time>.log`. To run it without
questions: `npm run setup -- -Kok D:\Workspace -Ad Alex -Sessiz` (`-YalnizDenetim` only checks the
prerequisites).

### Everyday start and stop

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

There are two kinds of install. Mensyn tells them apart by how it was installed; there is no switch in
the app. **Settings > Version** shows which one you have.

|                 | User install                                                                                                        | Developer install                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| How             | From a signed release: `system` is a link to a read-only `core\vX.Y.Z` folder                                       | `git clone` of the repository into `system` |
| Core code       | Locked. The team cannot change it, even if you ask                                                                  | Open: you and the team can change anything  |
| Updates         | Only releases signed by a key in [`allowed_signers`](allowed_signers); the old version stays for one-click rollback | Live update from your local `main`          |
| Your changes    | Rules, playbooks and plugins in the layers (`extensions\overrides`, `data\knowledge\rules`, plugins)                 | Anywhere; propose them to Mensyn from **Settings > Version** |

**User install.** `Mensyn-Setup.exe` sets one up. By hand, from a release tag:

```powershell
node scripts\core-update.mjs adopt --root C:\Workspace --upstream <repository-url> --tag vX.Y.Z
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

## First steps

1. Add a project with the **+** next to **Projects** in the sidebar. A project is a folder with a git
   repository; Mensyn creates one if the folder has none.
2. Write a request in the chat box, for example "Add a dark mode toggle to the settings page".
3. Answer the coordinator's questions if it has any. It then assigns the task to a free agent.
4. Watch the agent's card and terminal on the right. You can type into a terminal at any time.
5. Review the result. Work that changes nothing you would judge by eye is merged once its tests pass.
   Everything else arrives as an approval card on the **Home** page.

New installs start with careful settings: every tool call in an agent terminal asks for permission, and
remote access is off. Once you trust the setup, you can let agents edit files without asking by setting
`WORKSPACE_PERMISSION_MODE=acceptEdits` (or `auto`) in `.env`. The mode that skips all permission checks
cannot be turned on. Remote access over Tailscale is turned on with `scripts\tailscale-access.ps1`.

The full guide is in [`docs/usage.md`](docs/usage.md).

## Usage limits and cost

Mensyn runs several Claude Code sessions at the same time: the coordinator plus six agents by default. Your
usage grows roughly with the number of agents working, and a busy day can use a lot of it.

- Pro and Max plans have a five-hour limit and a weekly limit. Claude and Claude Code share the same limits,
  so the team's work and your own chats draw from one allowance.
- When a limit is reached, the agents stop and the affected tasks wait until it resets.
- Anthropic sets its advertised plan limits for ordinary, individual use. Running many agents for long
  hours is heavier than that, so keep an eye on the **Usage** page and lower the number of agents if you
  hit the limit often.
- The number of agents and how many heavy jobs run at once are settings (`ekip.calisanSayisi` in `data\setup.json`, and
  `slot`, `testSlot` and `gpuSlot` in `data\throttle.json`).

## Claude account and Anthropic's terms

Mensyn is an independent open-source project. It is not made, endorsed or supported by Anthropic.

- Mensyn starts the unmodified Claude Code program that you installed from Anthropic and that you signed
  in to yourself. It does not collect, store or forward your Claude credentials.
- Your use of Claude and Claude Code through Mensyn is governed by Anthropic's terms: the
  [Consumer Terms](https://www.anthropic.com/legal/consumer-terms) for Free, Pro and Max plans, the
  [Commercial Terms](https://www.anthropic.com/legal/commercial-terms) for API and business accounts, the
  [Usage Policy](https://www.anthropic.com/legal/aup) and the
  [Claude Code legal page](https://code.claude.com/docs/en/legal-and-compliance). Following them is your
  responsibility.
- Use your own account only. Do not share it, and do not offer Mensyn to other people as a service that
  runs on your subscription.
- "Claude" and "Claude Code" are trademarks of Anthropic. This project uses the names only to say what it
  works with.

## Optional tools

Some agent commands use programs that Mensyn does not install. Without them, the rest of Mensyn works
as usual.

| Program                   | Used for                                      |
| ------------------------- | --------------------------------------------- |
| Microsoft Edge (built in) | PDF output and screenshots (`doc`)            |
| Python 3                  | PDF reports (`doc`) and some CAD helpers      |
| ffmpeg                    | Video thumbnails and checks                   |
| Blender                   | 3D models and renders (`cad`)                 |
| KiCad                     | Electronics checks (`eda`)                    |
| Tailscale                 | Opening Mensyn from your own other devices |

## Documentation

- [`docs/usage.md`](docs/usage.md): the user guide
- [`docs/architecture.md`](docs/architecture.md): how the parts fit together
- [`docs/ci.md`](docs/ci.md): continuous integration and the test projects
- [`CONTRIBUTING.md`](CONTRIBUTING.md): development setup and how to send changes
- [`SECURITY.md`](SECURITY.md): how to report a vulnerability
- [`CHANGELOG.md`](CHANGELOG.md): release notes

## License

Mensyn is released under the Apache License 2.0; see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). The
license covers this repository only. Claude Code, the Claude Agent SDK and any other Anthropic software that
Mensyn runs or installs are Anthropic's proprietary software, under Anthropic's own terms. Third-party
components and their licenses are listed in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
