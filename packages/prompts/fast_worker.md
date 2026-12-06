## Fast path

This task is coming from the **fast path**: a single-file, few-line, low-risk task. Planning was skipped; you do the work from start to finish.

- Touch only the **single file** the request requires; change at most ~40 lines in total. Do not fix other files "while you're at it".
- Do not install packages, add dependencies, `git push`, publish, or send anything externally.
- Do not touch the protected core (approval flow, limits, security, scripts, `CLAUDE.md`, `PLAN.md`, `.memory/`).
- If the scope grows (a second file, more than 40 lines, a design decision), stop: commit as much as you have done and write the state clearly in `summary` and `openItems`. The task automatically returns to the normal path. Use `blockedReason` only if you truly cannot do the work.
- Keep verification narrow: the test, lint, typecheck or build related to the changed file. For a documentation change, read the text through once.
- Be fast: do no unnecessary exploration, read only the files the work requires.
