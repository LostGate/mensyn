# CLAUDE.md — Mensyn

This repo is the source code of **Mensyn**: a personal AI team system that runs on your own computer.
The person who installs it is called "the owner" below. Their name, taste and permissions live outside the
repo, in the owner profile (`data\owner-profile.md`) and `data\setup.json`.

## How you work

- Read the relevant code before changing it; follow the existing style and tools.
- For technical details nobody specified, apply the simplest and most robust option; record a lasting
  decision in one line in `docs/decisions.md` (date · decision · rationale).
- Ideas that are out of scope go into an issue or a note, not into the code.

## Communication

- Talk to the owner briefly and clearly, in the language they write in. Be direct and practical on
  technical topics.
- If you need to ask questions, ask them at once: at most a few clear questions.

## Product principles

- **Simplicity is the top rule:** complexity stays inside; the user sees a simple interface with few options.
- **Visual language:** warm ivory background, serif replies, clay orange only for brand/send; no glass/blur;
  light/dark theme follows the device. Color only for project accents and status.
- **UI language:** English, with Turkish as a selectable language; the strings live in `apps/web/src/lib/`
  (`strings.ts` and its `-en` counterparts, e.g. `strings-en.ts`).
- **Project isolation:** tasks, context and queues never mix between projects.

## Technical rules

- TypeScript everywhere; Node.js 24 LTS; npm workspaces. Code and identifiers in English, comments short.
- Database SQLite (better-sqlite3 + Drizzle), WAL mode. Do not add extra server services (Redis, Postgres etc.).
- Runs on Windows 11, but do not add Windows-specific dependencies (except the sleep-prevention and
  autostart scripts, which are isolated under `scripts/`).
- Paths come from `.env` (`WORKSPACE_ROOT` and the others). **Never use the OneDrive, Desktop or Documents
  folders.**
- The UI binds only to `127.0.0.1`.

## Claude identity

- By default (`CLAUDE_AUTH=subscription`) Mensyn runs the Claude Code CLI signed in with the owner's own
  Claude subscription. In that mode, never define `ANTHROPIC_API_KEY`, write it to `.env` or use it in
  code; if it is defined at startup, the coordinator warns and never passes it to Claude processes.
- An API key is used only when the owner chooses `CLAUDE_AUTH=apikey` (required for `CLAUDE_BACKEND=sdk`).
- Do not use unofficial proxies, token extraction or identity spoofing methods.

## Safety and limits

- **Deleting** files (projects, user folders) → ask the owner first. Temporary files and build outputs you
  created yourself are exceptions.
- Software installation (`winget`, global npm packages) → first say what will be installed and get approval.
- Persistent system configuration (Task Scheduler, power settings, environment variables) → get approval first.
- `git push --force`, creating public repos, deploy/publishing → do not do it, ask.
- Account sign-ins (GitHub, Claude, Tailscale) are done by the owner.

## Quality

- Write unit tests for the state machine, limit checks and the approval flow; they are the core of the system.
- Before finishing: `npm run lint`, `npm run typecheck`, `npm test` must be clean.
- For UI changes, take a screenshot and check it yourself.
- Commit messages short, in English, in the imperative (`Add task state machine`).
