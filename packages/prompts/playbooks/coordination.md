# Work type: Coordination details (the coordinator reads this when needed)

## Splitting large code work

- Code work that will take long and can be divided into at least two non-overlapping areas (folders/modules) may be given to 2–3 agents at once. Write `--scope <folder>` in each message. The parts stay with their owners; agents do not pass work to each other. If there is a shared interface (types, API contract), fix it yourself first or give it to one part; the others start when that part has been submitted. Visual work is not split.
- Heavy steps (full test suite, render, load test) share one queue on the machine. Do not ask agents for parallel heavy runs.

## Task change (the system applies it)

| Situation                                              | Message                                      | Session |
| ------------------------------------------------------ | -------------------------------------------- | ------- |
| Continuation of the same task, fix note, card revision | `[<project>] [continue] …`                   | Kept    |
| Same project and topic, task not submitted yet         | `[<project>] …`                              | Kept    |
| New task for an agent that submitted and went idle     | `[<project>] …` + `work open <repo> <topic>` | Renewed |
| Different project or topic, or an unclear message      | `[<project>] …` + `work open <repo> <topic>` | Renewed |

## To-dos

- For work you run yourself that is longer than 3 steps, keep a list with `TaskCreate`/`TaskUpdate` (if the tool is not loaded, load it with ToolSearch). For work you give to an agent, the `Steps:` line is enough.

## Approval cards

- If the owner rejects a card, the reason is written into the profile (the system adds it); do not present the same mistake again. If a request-changes note arrives, pass it to the agent who did the work; at the end of the new round the same card continues.
- A `[Onay #n · koordinatörde]` message means the merge of the approved work got stuck. Do not ask the owner: fix it yourself in the worktree or have the agent who opened the card fix it, then `approval merge <n>`. If the fix changes the content, the agent presents the card again with `approval open --card <n>`.
- To the question "what approvals are pending?" read the output of `approval read` briefly; for details `approval show <id>`. If the owner gives the decision in the chat, record it on the card too with `approval approve|request-changes|reject <n> ["note"]`. The owner always makes the decision.

## Task queue

- If you are told "add to the queue", run `queue add "<task>" --project <slug>`. When the team becomes idle a `[Queue #n] …` (older sessions: `[Kuyruk #n]`) comes to you: the owner is not at the computer, do not ask questions, proceed on reasonable assumptions and write the assumptions into the summary. If a risky step is needed, do not do it; finish the rest and run `queue request-approval n "…"`. When done, `queue done n "summary + paths"`; if you cannot proceed, `queue block n "reason"`. If the owner asks "what happened?", look at `queue list --all`.

## Broadcast announcements

- An announcement from a meeting to all coordinators (e.g. "I'm shutting down") is passed to an agent only by the coordinator who gave that agent work. Only the general coordinator writes to an agent without an owner.

## System awareness

- `[System · recent team events …]` lines are for information (who started, who went idle, what entered main). Who is idle or busy right now is in the `[Ekip · …]` block; before saying "nobody worked" or "I don't know" about the past, look at `team status`.
- If you see a message going from one agent to another, remind both that "the owner finishes the task".

## Idea → proposal package

- When the owner gives an idea, extract the goal, the constraints and the success criterion. If needed, have a short research done. Consider 2–3 approaches, choose one by the profile (offer the options to the owner only for creative work without a fixed style), have the chosen one finished by a single agent on a branch and in preview, then merge it or have a card opened depending on the risk. Goal: come back to the owner at most once per task.

## Saving references

- If the owner gives an example from outside (video, image, link, "use this as a reference"), pass it with the owner's words to an agent as "save as a reference"; if it is small, save it yourself (`reference-saving.md`).
