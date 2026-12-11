# Contributing to Mensyn

Thanks for your interest. Bug reports, fixes and small improvements are all welcome. For a larger change,
open an issue first so we can agree on the approach before you spend time on it.

Security problems are not reported in public issues; see [`SECURITY.md`](SECURITY.md).

## Development setup

You need Windows 10 or 11, Node.js 24, Git and, for anything that starts agents, Claude Code signed in to
your own account (see the [README](README.md#install)).

```powershell
git clone https://github.com/LostGate/mensyn.git C:\Workspace\system
cd C:\Workspace\system
npm install
copy .env.example .env
```

| Command                     | What it does                                                |
| --------------------------- | ----------------------------------------------------------- |
| `npm run dev:coordinator`   | Coordinator service with reload (`tsx watch`)               |
| `npm run dev:web`           | Web interface in dev mode on `127.0.0.1:4100`               |
| `npm start -w apps/desktop` | Desktop window                                              |
| `npm test`                  | Tests (vitest)                                              |
| `npm run typecheck`         | TypeScript check of every package                           |
| `npm run lint`              | ESLint                                                      |
| `npm run format:check`      | Prettier check (`npm run format` fixes it)                  |
| `npm run db:generate`       | New migration after a change to `packages/db/src/schema.ts` |

To work on the interface without a coordinator or Claude account, open `http://127.0.0.1:4100/?sahte=1`.
It fills the chat and the team view with demo data.

[`docs/architecture.md`](docs/architecture.md) explains how the apps and packages fit together.

## Making a change

- Keep a pull request to one topic. Small pull requests are reviewed faster.
- TypeScript everywhere, on Node.js 24. Write new code, identifiers, comments and commit messages in English.
  Some older code still has Turkish comments and identifiers; you do not need to translate them as part of an
  unrelated change.
- Interface text lives in `apps/web/src/lib/` (`strings.ts` and the English `-en` files). Add every new
  string in both languages.
- The database is SQLite through Drizzle. Do not add server dependencies such as Redis or Postgres.
- Windows-only code belongs in `scripts/`. Do not add native dependencies that only build on one platform
  to the apps or packages.
- The web interface must keep binding to `127.0.0.1` only.
- Add or update tests for what you change. Tests must not reach the network; use the existing fakes (a fake
  `claude.exe`, mocked `fetch`).
- Commit messages are short and in the imperative: `Fix scroll on the Files page`.

## How changes reach Mensyn

Mensyn has one main repository, and the maintainer has the last word on what goes into it. There is no way
to change the core of a user install locally, so every improvement goes through a pull request.

- **From a developer install** (a `git clone`): make the change on a branch (the team does this in its own
  worktrees), then use **Settings > Version > Propose to Mensyn**. It pushes the branch to your fork and opens
  the pull request with `gh`, after you confirm. From the terminal: `node scripts/contrib.mjs propose --branch
<branch> --title "<title>" --yes`. **Update from Mensyn** (`node scripts/contrib.mjs sync --yes`) merges the
  latest `main` into your local `main`.
- **From a user install**: the core is locked, so the team drafts a bug report instead of a patch
  (`node scripts/bug-report.mjs draft --title … --steps …`). Personal data is removed. The report is sent as
  an issue only when you press **Send** in Settings > Version.
- **Releases** are tags on `main` signed with the maintainer's SSH key (`scripts/release.mjs cut`). User
  installs only install tags that verify against the keys in [`allowed_signers`](allowed_signers), using the
  copy pinned at install time, so a tag cannot bring in a key of its own. A new signing key is added by a
  release signed with the current one.

## Before you open a pull request

Run these and make sure they pass:

```powershell
npm run typecheck
npm run lint
npm run format:check
npm test
```

The CI workflow runs the same steps on `windows-latest`, plus the slower test projects; see
[`docs/ci.md`](docs/ci.md). In the pull request, say what changed, why, and how you tested it. For a visible
change, add a screenshot.

## License

Mensyn is licensed under the Apache License 2.0 ([`LICENSE`](LICENSE)). By sending a contribution, you agree that it is licensed
under the same terms, as described in section 5 of the license.
