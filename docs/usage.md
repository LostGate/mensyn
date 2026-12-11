# Mensyn: Usage

Mensyn is a personal AI team that carries out the work in your projects for you. You write, the team does the work, and you approve the result.

## Starting and stopping

| What      | Command (PowerShell, inside `C:\Workspace\system`)           |
| --------- | ------------------------------------------------------------ |
| Start     | `powershell -ExecutionPolicy Bypass -File scripts\start.ps1` |
| Stop      | `powershell -ExecutionPolicy Bypass -File scripts\stop.ps1`  |
| Interface | http://127.0.0.1:4100                                        |

New code that reaches main through `work land` goes live on its own: once the system is idle (no voice conversation and no running task), the coordinator restarts, and the interface too if needed; agent terminals stay open. Stop closes everything, terminals included; to leave the terminals open, use `stop.ps1 -TerminallerKalsin`.

If autostart is installed, the system starts by itself about 30 seconds after you sign in to Windows (`scripts\autostart.ps1`; use `-Kaldir` to remove it). If the computer shuts down, the system stops; when it comes back, tasks resume where they left off. While there is work, the computer does not go to sleep; the screen may turn off.

## Daily use

1. **Write.** Type in plain language into the "What should we do?" box on the main screen and press Enter. If a project tab is selected, the task goes to that project; if you are on "All", the Coordinator picks the project itself.
2. **Answer questions.** If information is missing, a multiple-choice question appears under "Questions". Click an option or type a short answer.
3. **Approve the plan (medium and large tasks).** A _Plan approval_ card appears under "Needs your decision": read the steps, the time estimate and the assumptions, then choose **Approve**, **Request changes** (a note is required) or **Reject**. Small tasks start without approval.
4. **Follow along (optional).** Click a task under "In progress" to see its plan steps and live activity. The buttons at the top:
   - **Pause / Resume**: stops the current step and continues it from where it left off.
   - **Redirect**: write an instruction; the current step restarts with it, and it applies to every later step.
   - **Cancel**: the task stops and its branch is deleted; the main project is not touched.
   - **Retry**: continues a blocked task once the problem is fixed.
5. **Review the delivery.** The _Delivery review_ card shows a summary, the changed files and an expandable **memory changes** section.
   - **Approve** → the changes are merged into the main branch, pushed to GitHub, and the project memory is updated.
   - **Request changes** → the task goes back for a revision round with your note, then returns for review.
   - **Reject** → the task branch is deleted; if you give a reason, it is added to `decisions.md`.

## Limits

Without your approval the team **never**: spends money, publishes anything outside (site, repository, social media), sends messages or email, deletes files outside its worktree, or writes directly to the main branch. If such an action is needed, the task stops and a _Limit override_ card appears: **Allow** or **Reject**. Files outside Git, such as SolidWorks or STL files, are read only.

## Project memory

Each project's `.memory\` folder (identity, technical, decisions, status, assets, notes) is the team's context. Agents cannot write to it directly; their proposals appear as a diff on the delivery card and are applied only with your approval. Mensyn updates the "automatic" sections in `status.md` and `assets.md`; you can edit the rest by hand.

## New project

Use the **+** next to the tabs: name, project folder (must be a git repository; not OneDrive, Desktop or Documents) and accent color.

## Remote access

If Tailscale is installed and signed in: `powershell -ExecutionPolicy Bypass -File scripts\tailscale-access.ps1`. The `https://…ts.net` address it gives you opens only from your own Tailscale devices; no port is exposed to the internet.

## Quota and cost

All agents run on your own Claude subscription and share its limits with your own Claude chats. If a limit runs out, the task becomes _Rate limited_ and continues by itself when the limit resets. See [Usage limits and cost](../README.md#your-claude-account-and-usage-limits) in the README.

## Troubleshooting

| Symptom                                  | What to do                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------- |
| "Coordinator offline" on the main screen | Restart with `scripts\start.ps1`                                                 |
| Task is _Blocked_                        | Read the error on the task page, fix the problem, then **Retry**                 |
| An approved task could not be merged     | The main project has uncommitted changes: commit or discard them, then **Retry** |
| Details                                  | Logs: `C:\Workspace\data\logs\` · Health: http://127.0.0.1:4100/api/saglik       |

## How Mensyn improves itself

1. A task you give the Mensyn project also runs on its own branch and in its own worktree; it does not touch the running system.
2. During review a test environment is set up: install, tests and build run, then a trial start is done on a separate port (4210+) with a copy of the database. The live system is not touched.
3. If protected files change (approval flow, limits, security, scripts, `CLAUDE.md`, `PLAN.md`), the delivery comes to you as a _critical_ approval.
4. If you approve, the change is merged into the main branch and the update starts in a separate process: the previous version is tagged, and the system is rebuilt and restarted.
5. If the health check fails, the merge is rolled back automatically and the previous version keeps running.
6. The result shows up on the main page as an update banner.

## Fast path

Small tasks (a typo fix, a short single-file document, a bug fix of a few lines) run without waiting for planning, with a single worker and a light review; the goal is to finish within minutes.

- **When it applies:** the task is sized _small_, changes only one file, and the change is at most 40 lines. The decision is made twice: during clarification based on the estimate, and after the work is done based on the actual change. If the limit is exceeded, the task automatically goes back to normal review.
- **Tasks that never qualify:** anything that touches protected files (approval flow, limits, security, scripts, `CLAUDE.md`, `PLAN.md`, `.memory`), sends or publishes anything outside (push, email, deploy and so on), installs packages, or asks for a _Limit override_ during the work. When in doubt, the normal path is used.
- **What stays the same:** critical approval, auto mode and **Undo** work exactly the same for fast path tasks. In the Mensyn project, if only documentation (`docs/`, `README.md`) changed, the test environment is skipped; if code changed, it is always set up.
- **In the task record:** the task list and task page show a ⚡ **Fast path** badge, and `status.md` shows "(fast path)" next to the task name. A task that left the fast path shows "Left fast path" and the reason (for example, line limit exceeded).
