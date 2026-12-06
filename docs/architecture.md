# Architecture

Mensyn is a set of Node.js programs on one Windows PC: a coordinator service, a web interface, a desktop
window and a handful of command-line tools that the agents use. All of them share one SQLite database and
one folder tree under `C:\Workspace`.

## Parts

```mermaid
flowchart LR
  you([You])
  desktop["Desktop app<br/>apps/desktop (Electron)"]
  web["Web interface<br/>apps/web (Next.js, 127.0.0.1:4100)"]
  coord["Coordinator service<br/>apps/coordinator"]
  db[("SQLite<br/>data\workspace.db")]
  subgraph team["Agent terminals"]
    direction TB
    lead["Coordinator agent<br/>(Claude Code)"]
    a1["Agent 1 … Agent 6<br/>(Claude Code)"]
  end
  cli["CLI tools<br/>work · task · approval · throttle …"]
  repos[("Project repositories<br/>and worktrees")]

  you --> desktop --> web
  web <--> coord
  web --> db
  coord --> db
  coord -- "starts and watches" --> team
  team -- "run" --> cli
  cli --> db
  cli --> repos
```

| Part                      | Folder                                            | What it does                                                                                                                                                                  |
| ------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coordinator service       | `apps/coordinator`                                | Starts the agent terminals, routes chat messages, keeps the task ledger, runs scheduled jobs (daily summary, backups, nightly tests) and holds the code behind the CLI tools. |
| Web interface             | `apps/web`                                        | The Next.js app: chat, team view, Home, to-dos, files, deliverables and usage. Binds only to `127.0.0.1`.                                                                     |
| Desktop app               | `apps/desktop`                                    | An Electron window around the web interface. Starts the services if they are not running.                                                                                     |
| Database                  | `packages/db`                                     | Drizzle schema and migrations for SQLite in WAL mode.                                                                                                                         |
| Shared code               | `packages/shared`                                 | Constants, zod schemas, path and setup helpers used by every app.                                                                                                             |
| Prompts                   | `packages/prompts`                                | The role prompts for the coordinator agent and the workers.                                                                                                                   |
| Heavy-job queue           | `packages/nazik`                                  | The `throttle` command (see below).                                                                                                                                           |
| File checks               | `packages/belge`                                  | The `doc` command: HTML to PDF, screenshots, contrast and text checks.                                                                                                        |
| CAD, electronics, printer | `packages/cad`, `packages/eda`, `packages/yazici` | The `cad` (Blender), `eda` (KiCad) and `printer` commands.                                                                                                                    |

The web interface talks to the coordinator over a local WebSocket on the next port up (4101 by default).
Nothing listens on another network interface unless you turn on remote access.

## Folders on disk

```text
C:\Workspace\
  system\                 this repository
  projects\<name>\        one git repository per project, each with a .memory\ folder
  data\                   database, logs, setup.json, throttle.json, knowledge base, temp files
  .worktrees\<agent>\     one worktree per agent and repository
```

Paths come from `.env` (`WORKSPACE_ROOT`, `DB_PATH` and so on). Personal settings such as your name, the
team's display names and the number of agents live in `data\setup.json`, outside git.

## Coordinator and agents

Every member of the team is a Claude Code session in its own terminal, started by the coordinator service
with node-pty. The terminals use the Claude Code that you installed and signed in to; Mensyn passes its
role prompt and settings on the command line and does not modify the program.

- The **coordinator agent** is the one you chat with. It clarifies the request, picks the project, splits
  large work into parts that do not overlap and assigns each part to one agent.
- The **agents** are equal general workers. A task stays with one agent from research to hand-over; agents
  do not pass work to each other.
- Agents report through the `task` command: `task progress` after each step, `task ask` when information is
  missing, `task submit` when the work is done. The coordinator checks the submission and brings it to you.

## Worktree and land flow

Agents never edit a project's main checkout.

```mermaid
sequenceDiagram
  participant A as Agent
  participant W as work
  participant R as Repository
  A->>W: work open <repo> <topic> [--scope <folder>]
  W->>R: new branch <agent>/<topic> in .worktrees\<agent>\<repo>
  A->>R: edit and commit on the branch
  A->>W: work land
  W->>R: rebase onto main
  W->>W: typecheck and tests (through throttle)
  W->>R: merge into main if everything passes
  W-->>A: result, or the failure to fix
```

- `--scope` limits an agent to one folder when a large task is split between agents.
- Lands take a lock and run one at a time; the others wait in line.
- A land runs the full test suite only when a core file changed, and otherwise only the tests that depend on
  the changed files. The vitest projects and when each one runs are described in [`ci.md`](ci.md).
- If the rebase conflicts or a test fails, the agent fixes it in its own worktree and runs `work land` again.
- When code reaches the Mensyn repository itself, the coordinator restarts once the team is idle, so the
  change goes live without a manual restart.

## Heavy jobs: throttle

Full test runs, builds, renders and load tests go through `throttle run -- <command>`. The command waits for
a free slot in a machine-wide queue and then runs at low process priority, so several agents do not start
heavy work at once and the PC stays responsive. The slot counts are in `data\throttle.json` (`slot`,
`testSlot`, `gpuSlot`); with `"otoSlot": true` the CPU and test slots follow the number of active agents
instead, capped by cores and free RAM and stepped down while the CPU is hot or memory is short
(`packages/nazik/dynamic-slot.mjs`). A Claude Code hook stops an agent that tries to run a heavy command without it.

## Approval cards

Each change has a risk level:

| Level | What it covers                                                                       | What happens                                           |
| ----- | ------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| 0     | Bug fixes, performance, documentation, internal tools, changes you described exactly | Merged once the tests pass                             |
| 1     | Anything judged by taste: a new look, images, renders, video, wording, design files  | Finished on the branch, then waits on an approval card |
| 2     | Publishing, deploying, pushing, spending money, deleting, installing software        | Never done without your explicit approval              |

The agent opens a card with `approval open` once the branch is rebased and its tests pass. The card holds a
title, a one-sentence summary, a preview (an image, a before-and-after pair or a local address), the reason
for the choice, the alternatives and folded technical details. Cards are stored in the `approval_cards`
table and appear on the **Home** page.

- **Approve** merges the branch with `work land`. For a publish card, it runs the command shown on the card.
- **Request changes** sends your note back to the agent, which fixes the work and reopens the same card.
- **Reject** closes the card, and the reason is recorded so the team does not repeat the mistake.

## Memory

Each project's `.memory\` folder holds its identity, status, technical notes, decisions and notes. Agents
read what they need at the start of a task and add one line to `technical.md` or `decisions.md` when they
learn something that should last. The shared knowledge base in `data\knowledge` holds the team's working
rules and the playbooks for each kind of work (code, design, documents, research, electronics, video).

## Security defaults

A new install starts with remote access off and with every tool call in an agent terminal asking for
permission. The web API rejects requests from other sites and from unexpected host names, and the file
routes refuse to serve keys and other secrets from the data folder. See [`../SECURITY.md`](../SECURITY.md)
for how to report a problem.
