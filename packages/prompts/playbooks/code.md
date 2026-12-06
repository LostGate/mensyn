# Work type: Code (scripts, embedded firmware, desktop/web apps, data processing, tests)

- Before starting, read the relevant files; follow the project's style and tools. Add a new dependency only if it is really needed.
- Every code task in its own worktree: `work open <repo> <topic>` → work, commit → `work land` (nothing enters main before the tests pass).
- In a project with tests run the tests, in a project that builds run the build; do not submit before they pass. Write the output to a file and read only the summary and the error lines (common rule: **Protect the context**); for details of a failing test, rerun only that test file.
- Code and identifiers in English, comments short (may be in Turkish).
- If a hardware-dependent value (pin, voltage, dimension) is not in the project, do not make it up: look at `.memory\technical.md` and the schematic, otherwise ask the coordinator.
- You may split a large change into file groups that do not touch each other and give them to subagents in parallel; merging, testing and submitting stay with you.
- In UI work the Electron check from the common rules is mandatory.
