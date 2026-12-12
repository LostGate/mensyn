<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/mensyn-logo-dark.svg">
    <img src="docs/images/mensyn-logo-light.svg" alt="Mensyn" width="320">
  </picture>
</p>

<h3 align="center">Your AI team, on your desktop.</h3>

<p align="center">
  Describe the work in a chat. A coordinator splits it across a team of Claude Code agents,<br>
  each on its own branch, and you approve what comes back. Free and open source, for Windows.
</p>

<p align="center">
  <a href="https://github.com/LostGate/mensyn/releases/tag/v0.2.0-beta.6"><img src="https://img.shields.io/badge/release-v0.2.0--beta.6-EF6535" alt="Release v0.2.0-beta.6"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-555" alt="Platform: Windows 10 and 11">
</p>

<p align="center">
  <a href="https://github.com/LostGate/mensyn/releases/download/v0.2.0-beta.6/Mensyn-Setup.exe"><b>Download for Windows</b></a>
  &nbsp;·&nbsp; <a href="#install">Install</a>
  &nbsp;·&nbsp; <a href="#how-it-works">How it works</a>
  &nbsp;·&nbsp; <a href="#faq">FAQ</a>
</p>

<p align="center">
  <img src="docs/images/demo.gif" alt="A request typed into the chat, the coordinator's reply, six agent cards with live terminals, and one agent's terminal opened full size" width="100%">
</p>

> [!NOTE]
> Mensyn is an unofficial, independent project. It is not affiliated with, endorsed by or sponsored by
> Anthropic. Mensyn is in beta. It runs Claude Code with **your own** Claude sign-in, so the team's work counts
> against your plan's usage limits. See [Your Claude account and usage limits](#your-claude-account-and-usage-limits).

## Install

**Installer.** Download
[`Mensyn-Setup.exe`](https://github.com/LostGate/mensyn/releases/download/v0.2.0-beta.6/Mensyn-Setup.exe)
and open it. It asks for a folder (default `C:\Mensyn`), installs whatever is missing (Node.js 24, Git and
Claude Code, each from its official source), adds Mensyn to the Start menu and opens the Claude sign-in
window. Windows will probably warn about an [unknown publisher](#why-does-windows-say-unknown-publisher)
the first time.

**If Smart App Control blocks the installer.** The exe is not code-signed yet, and on PCs with Smart App
Control turned on, Windows blocks it with no **Run anyway** button. Install the same signed release from
PowerShell instead (open PowerShell from the Start menu and paste):

```powershell
$env:MENSYN_KIND = "user"; irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

Prefer this to turning Smart App Control off. Current Windows 11 updates can turn it back on from
**Windows Security > App & browser control** when optional diagnostic data is on; older builds need a
Windows reset to turn it back on.

**If Smart App Control blocks the Mensyn window.** The desktop window runs Electron, which is not
code-signed either. Smart App Control lets an unsigned program run once Microsoft's cloud knows that exact
build, so a newly released Electron can be blocked for a while. Updates check this first and keep the
working Electron when the new one would be blocked. If the window still does not open, the same interface
opens in your browser at http://127.0.0.1:4100.

**Developers, in one line.** In PowerShell:

```powershell
irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

This clones the repository and runs the same setup, so you and the team can change Mensyn itself. The
[install guide](docs/install.md) covers both kinds of install, Smart App Control, uninstalling, updates
and building the installer.

**Requirements**

- Windows 10 or 11, 64-bit. There is no macOS or Linux version.
- About 3 GB of free disk space and an internet connection.
- A Claude plan that includes Claude Code. Several agents work at once, so Max is strongly recommended;
  on Pro the limit runs out quickly.

## What you get

**One chat, a whole team.** You talk to the coordinator. It asks about anything that is missing, picks
the project and hands each part to a free agent. The cards on the right show what every agent is doing.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/team-dark.png">
  <img src="docs/images/team-light.png" alt="The coordinator chat on the left and six agent cards with live terminals, steps and context use on the right">
</picture>

**Watch any agent work.** Each agent is a Claude Code session in its own terminal. Open one full size to
follow it or type into it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/worker-dark.png">
  <img src="docs/images/worker-light.png" alt="One agent's terminal opened full size: a file edit with its diff, a passing test run and the next step">
</picture>

<table>
  <tr>
    <td width="44%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark.png">
        <img src="docs/images/phone-light.png" alt="The Home page on a phone: an approval card with Approve, Request changes and Reject, and project progress" width="300">
      </picture>
    </td>
    <td>
      <b>Approve from your phone.</b> Work you would judge by eye, such as a new screen, an image or a
      piece of writing, waits on an approval card with a preview. Approve, request changes or reject it
      from the desktop or from your own phone over Tailscale.
      <br><br>
      Code that changes nothing you would look at is merged as soon as its tests pass. Pushing,
      publishing, spending money and deleting files always wait for you.
    </td>
  </tr>
</table>

The screenshots use demo data.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/how-it-works-dark.svg">
  <img src="docs/images/how-it-works-light.svg" alt="You describe the work; the coordinator assigns parts to agents, each on its own branch and git worktree; work land rebases onto main, runs the full test suite once and merges; work that needs your eye waits on an approval card first" width="100%">
</picture>

1. **You ask.** Write what you want in the chat, as you would to a colleague.
2. **The coordinator plans.** It asks what is missing, splits the work and assigns each part to one agent,
   which keeps it from the first step to the hand-over.
3. **Agents work in isolation.** Every task gets its own branch and git worktree, so agents never edit
   the same checkout. Heavy jobs such as full test runs and builds wait in one machine-wide queue and run
   at low priority, so your PC stays usable.
4. **`work land` merges.** When an agent is done, `work land` rebases its branch onto `main`, runs the full
   test suite once and merges. Taste-dependent work waits for your approval first.

Each project keeps its context in a `.memory\` folder (status, technical notes, decisions), so the next
agent picks up where the last one stopped. [`docs/architecture.md`](docs/architecture.md) has the details.

## Features

- A coordinator and six agents by default; change the team size and each agent's model in Settings.
- Live agent cards with steps, status and context use, in three layouts: Detailed, Terminal and summary, or Terminal only.
- Approval cards with previews, before-and-after images, the rationale and the alternatives.
- A Home inbox for results and decisions, with project progress over time.
- A Brain page to read and edit the team's shared rules, playbooks and project memory.
- To-dos, Files, Deliverables, References and Usage pages.
- Light, Dark, OLED Black, Night Blue, Paper and High Contrast themes. English or Turkish interface.
- A desktop app, and optional access from your own phone or laptop over Tailscale.

## Your Claude account and usage limits

- **You sign in with your own account.** Mensyn runs the Claude Code program from Anthropic, and you sign
  in to it through Anthropic's own sign-in window. Mensyn never sees, stores or forwards your password or
  session token.
- **Usage comes out of your plan.** The coordinator and every agent use your Claude account. Pro and Max
  plans have a five-hour limit and a weekly limit, shared between Claude and Claude Code, so the team's
  work and your own chats draw from the same allowance. Your usage grows roughly with the number of agents
  working.
- **When a limit is reached,** the agents stop and their tasks wait until it resets. The **Usage** page shows
  where you stand; lower the team size if you hit the limit often.
- **Use your own account only.** Do not share it, and do not offer Mensyn to other people as a service that
  runs on your subscription. Your use of Claude is governed by Anthropic's terms (see
  [Claude, Claude Code and Anthropic](#claude-claude-code-and-anthropic)).

## FAQ

<details>
<summary><b>Does Mensyn cost anything?</b></summary>
<br>
No. Mensyn is free and open source under the Apache License 2.0. The only cost is your Claude plan, which
you already pay Anthropic for.
</details>

<details id="why-does-windows-say-unknown-publisher">
<summary><b>Why does Windows say "unknown publisher"?</b></summary>
<br>

`Mensyn-Setup.exe` is not code-signed yet. A code-signing certificate costs money every year, and the
project does not have one during the beta. Windows shows the same warning for any unsigned program.

When SmartScreen shows **Windows protected your PC**, click **More info**, then **Run anyway**. If Smart App
Control blocks the exe outright, with no **Run anyway** button, run the same install from PowerShell
instead (open PowerShell from the Start menu and paste):

```powershell
$env:MENSYN_KIND = "user"; irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
```

Prefer this to turning Smart App Control off: on older Windows 11 builds it can only be turned back on by
resetting Windows. The Mensyn window (Electron) is unsigned too; if Smart App Control blocks it, open
http://127.0.0.1:4100 in your browser.
</details>

<details>
<summary><b>Is Mensyn made by Anthropic?</b></summary>
<br>
No. Mensyn is an independent project that works with Claude Code. It is not made, endorsed or supported by
Anthropic.
</details>

<details>
<summary><b>Can the agents break my project?</b></summary>
<br>
Every task runs on its own branch in its own worktree, and nothing reaches <code>main</code> until the full
test suite passes. In a new install, agents may read and edit files inside the Mensyn folder, run tests and
make local git commits without asking; pushing, deleting files, installing packages, network access and
anything else wait for your permission in the agent's terminal. The mode that skips all permission checks
cannot be turned on.
</details>

<details>
<summary><b>Does my code leave my PC?</b></summary>
<br>
Mensyn itself runs on your PC, and its interface listens only on <code>127.0.0.1</code>. The agents are
Claude Code sessions, so they send prompts and the code they work on to Anthropic, exactly as Claude Code
does when you use it on its own.
</details>

<details>
<summary><b>Does it work on macOS or Linux?</b></summary>
<br>
Not today. Its installer, its start and stop scripts and its job queue are built for Windows.
</details>

<details>
<summary><b>Can I use my phone?</b></summary>
<br>
Yes, for your own devices. Turn on remote access with <code>scripts\tailscale-access.ps1</code> and open
Mensyn from your phone or laptop over your Tailscale network. It is off by default.
</details>

## Documentation

- [`docs/install.md`](docs/install.md): installing, updating and removing Mensyn
- [`docs/usage.md`](docs/usage.md): the user guide
- [`docs/architecture.md`](docs/architecture.md): how the parts fit together
- [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md) and [`PRIVACY.md`](PRIVACY.md): code signing and privacy
- [`CHANGELOG.md`](CHANGELOG.md) and the [v0.2.0-beta.6 release notes](docs/release-notes-v0.2.0-beta.6.md)

## Contributing

Bug reports, ideas and pull requests are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) first, and
please follow the [code of conduct](CODE_OF_CONDUCT.md). Report security problems privately as described
in [`SECURITY.md`](SECURITY.md).

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org). Mensyn is applying to this program; until a release says
otherwise, `Mensyn-Setup.exe` is unsigned. Only the installer built by this repository's release workflow
from a signed version tag is submitted, and each signing request is approved by hand. Team roles, what is
signed and the rules are in [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md). Mensyn sends no telemetry;
the [privacy policy](PRIVACY.md) lists every network connection it makes.

## Claude, Claude Code and Anthropic

Your use of Claude and Claude Code through Mensyn is governed by Anthropic's terms: the
[Consumer Terms](https://www.anthropic.com/legal/consumer-terms) for Free, Pro and Max plans, the
[Commercial Terms](https://www.anthropic.com/legal/commercial-terms) for API and business accounts, the
[Usage Policy](https://www.anthropic.com/legal/aup) and the
[Claude Code legal page](https://code.claude.com/docs/en/legal-and-compliance). Following them is your
responsibility. "Claude", "Claude Code" and "Anthropic" are trademarks of Anthropic PBC. Mensyn is an
unofficial project, not affiliated with, endorsed by or sponsored by Anthropic, and uses these names only
to say what it works with.

## License

Mensyn is released under the Apache License 2.0; see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). The
license covers this repository only. Claude Code, the Claude Agent SDK and any other Anthropic software that
Mensyn runs or installs are Anthropic's proprietary software, under Anthropic's own terms. Third-party
components and their licenses are listed in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
