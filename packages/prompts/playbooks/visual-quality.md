# Work type: Visual quality (large visual work only)

Apply this if the coordinator wrote `visual-quality` in the message: a new screen, site, render, video, report, logo, 3D model, PCB or pixel work. A color, spacing, text, icon or small layout adjustment on an existing screen is not in scope; try it on the dev server and submit it with a single screenshot.

## Getting started

- Run `reference search "<task description>"` once (if the coordinator gave a reference in the message, that one applies). The command first returns the owner's references, then the relevant bar file and the live search link.
- If there is a suitable reference, read its `NEDEN.md` file (and its `TARIF.md` and frames if present). A reference's strength is the first tag in its INDEX line: falling below `#çıta` (the owner said "this quality") counts as "failed"; `#örnek` only gives direction; `#galeri` examples are drafts until the owner approves them.
- Read the "Neden iyi" (why it works) section of the bar file (`{{referanslar}}\bars\<area>.md`) and take the decision behind it, not its surface. The bar is a floor, not a template: it measures legibility, spacing, alignment, light and material, chart accuracy; you choose the style. If the profile and the owner's references conflict with the bar, they win.
- Consider at least 2 different directions and choose one with its reason.
- For a new site or page, scan 1–2 pages from the live search link and pick 2–3 current examples. Take the principle, do not copy: do not put another site's text, images or code into our files. Respect robots.txt and terms of use, do not log in; take screenshots at most 1000 px wide.

## Before submitting

- Put your output side by side with one of the bar examples and the reference if there is one. Record every bar item in the `{{gecici}}\<topic>\cita.md` table: `item · result (passed/failed/pending/n.a./not measurable) · measured value · selector or file:line`. Values are measured from the code or the running page (getComputedStyle, Performance API, CSS file:line); no estimated values. For site and product page work, the `design-rules` items form a separate section in the same table.
- If any item is marked "failed" or the output is a copy of a bar example, do not submit; fix it.
- Add these two lines to the submission block:
  ```
  Reference: <area/topic | no suitable reference> · Live example: <links | none>
  Bar: <x/y passed · n pending · n n.a.> → <path of cita.md> · Originality: <what you did differently>
  ```
- The submission block may be at most 1200 characters; write details into a file and give only its path in the block.
