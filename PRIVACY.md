# Privacy policy

Mensyn runs on your own computer. It has no Mensyn server, no account and no telemetry: it does not collect
usage data, crash reports or analytics, and it sends nothing to the Mensyn project.

The interface listens only on `127.0.0.1` (this computer). Your projects, task history and settings stay in
the folder you installed Mensyn in.

## Network connections

| When                                              | Where it connects                                                                                   | What is sent                                                                                                  | Can it be turned off?                                                    |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Once a day, automatically (installed version)     | GitHub (`github.com/LostGate/mensyn`), to check for a new release                                   | Nothing about you. It is a `git fetch` of release tags; like any web request, GitHub sees your IP address.    | Yes: set `WORKSPACE_UPDATE_CHECK=off` in `.env` and restart Mensyn.      |
| During installation, after you confirm            | nodejs.org, Git for Windows (winget or GitHub), Anthropic's Claude Code installer, the npm registry | Downloads only. The installer's first page lists the programs it installs.                                    | Yes: install the prerequisites yourself first; the installer skips them. |
| While agents work                                 | Anthropic, through Claude Code, signed in with your own Claude account                              | What you and the agents send to Claude. This is how Mensyn works; Anthropic's terms and privacy policy apply. | It is the core function.                                                 |
| When you approve a delivery card                  | The git remote of that project (for example your GitHub repository)                                 | The approved commits.                                                                                         | Only happens on your approval.                                           |
| When you click **Send** on a bug report draft     | GitHub, as an issue in the Mensyn repository, using your own GitHub CLI sign-in                     | The draft you reviewed. Paths, names, e-mail addresses and keys are removed before you see it.                | Only happens on your click.                                              |
| If you turn on remote access                      | Your own devices, over your Tailscale network                                                       | The Mensyn interface.                                                                                         | Off by default (`WORKSPACE_REMOTE_ACCESS=off`).                          |
| If you turn on phone notifications in the browser | Your browser's push service                                                                         | Short notification texts (for example "card ready").                                                          | Off until you allow notifications.                                       |

Agents can also use the web or other services when a task asks for it, the same way Claude Code does on its
own. They do this inside the permission mode you chose (`WORKSPACE_PERMISSION_MODE`).

## Questions

Open an issue or, for anything sensitive, report it privately as described in [`SECURITY.md`](SECURITY.md).
