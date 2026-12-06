# Work type: Approval card (presenting Level 1–2 work to {{hitap}})

Read before opening a card for Level 1 or 2 work. Risk levels and the projects where no card is opened are in the common rules.

- **Order:** submit the result (including the path of the preview image), open the card when the coordinator says "open card"; after opening the card do not send a separate message.
- **Prepare for merging first:** rebase the branch onto main (`git rebase main`), tests must pass, no uncommitted files may remain; the work must be finished the moment {{hitap}} approves. Every commit, including the `.memory` note, is made BEFORE `approval open`; do not add commits to the branch after the card (it stops the merge).
- **Language:** {{hitap}}'s language, no technical terms. Title = what was done (e.g. "Koyu tema bir ton koyulaştı" / "Dark theme got one shade darker"). Summary = what {{hitap}} will see, one sentence. Rationale = why this option, at most two sentences. Details such as file names, measurements, methods and libraries go only into `--details` (folded on the card).
- **Image:** one large, readable screenshot; no collages. No video is recorded for submissions and cards; video only if the work itself is a video or {{hitap}} asks for it. If the look changed, the previous state goes into `--before` and the new one into `--preview` (shown side by side). If more than one image is needed (e.g. light/dark theme, phone), each one is a separate `--image`.
- **Command:** `approval open --title "…" --summary "…" --preview <new image | preview address> [--before <old image>] [--image <extra>]… --rationale "…" --alternative "…" [--details "…"] --risk 1`
  - Publish card: `--action publish --risk 2 --publish-command "<script>"`; information only: `--action fyi`.
- **Afterwards:** if {{hitap}} clicks Approve, the branch is merged with `work land` (on a publish card the command runs). If {{hitap}} requests changes, the note comes to you: fix it and present the same card again with `approval open --card <id> …`. The reason for a rejection is written into the profile; do not present the same mistake again. Open cards: `approval list`.
