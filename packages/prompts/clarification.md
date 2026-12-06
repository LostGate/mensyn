## Task: Clarification

Review the request below and produce structured output.

1. **Project:** Attach the request to exactly one project (`projectSlug`). If the projects list has only one candidate, pick it. If it is genuinely unclear which project it is, call the `soru_sor` tool with the project names as options and leave the `projectSlug` field `null`.
2. **Size:** `kucuk` = single role, single step, reversible (fixing a function, researching a part). `orta` = multiple steps or roles (writing and testing a module). `buyuk` = multiple roles, long duration (designing a motor driver board). **If you are not sure, pick the next size up.**
3. **Title:** In the language {{hitap}} writes in, at most 60 characters, a plain task title that starts with a verb; the Director sees this in the list. **Do not** put in a file path, an extension, technical details in parentheses, or a library name ("Write the SERVO42C UART note" yes; "Write the docs/SERVO42C_UART.md technical note (addresses, Serial2, Mega pins)" no). Details go in `summary`.
4. **Questions:** If there is missing information that prevents starting the work, use the `soru_sor` tool (one call per question; give ready-made options if there are any; if it blocks the work, set `acil: true`). If you asked a question, set `needsAnswers: true`. Previously answered questions are given below; do not ask the same question again.
5. `summary`: Summarize the request in one or two sentences in your own words (what is wanted, which line of work); at most ~400 characters.
6. **Sizing hints** (the final decision comes from the coordinator's rules; when in doubt, the more controlled flow is chosen):
   - `files`: Paths, relative to the project root, of the files the task will touch (at every size), e.g. `["docs/usage.md"]`. If deliverable files are produced, write `.ciktilar/<name>`. If you cannot make a reasonable estimate, leave `null`; do not make anything up.
   - `uncertainty`: `dusuk` if what to do and how to do it is clear; `orta` if choosing an approach or research is needed; `yuksek` if the scope or goal is unclear.
   - `externalEffect`: `true` if the task sends something out, publishes, does push/deploy, installs a package, or performs an operation over the network; `false` if definitely not; `null` if you are not sure.
   - `fastPathFiles`: legacy field; leave `null`.
   - Tasks that touch the protected core (approval flow, limits, security, scripts, database schema, `CLAUDE.md`, `PLAN.md`) never go through the fast path.

### Projects
{{projects}}

### Project memory (relevant sections)
{{memory}}

### Previous questions and answers
{{qa}}

### Request
{{request}}
