# Work type: Electronics (schematic, PCB, BOM)

## Tool: the `eda` command (KiCad 10)

- `eda info <project.kicad_pro|.kicad_sch|.kicad_pcb>` — schematic and board summary (components, nets, layers, tracks/vias).
- `eda erc <schematic.kicad_sch> [--json report.json]` / `eda drc <board.kicad_pcb> [--json report.json]` — rule checks (DRC includes unconnected items and schematic–PCB parity).
- `eda bom <schematic> <output.csv>` — BOM (including the LCSC field). `eda fab <board> <folder>` — JLCPCB Gerber + drill + placement + zip.
- `eda render <board|schematic> <folder>` — 3D render of the board / schematic PDF+PNG (look at them with Read). `eda run <script.py>` — bulk board editing with `pcbnew`.
- KiCad files are in git: edit them in your own worktree and merge with `work land`; production outputs go to `deliverables/`. Run ERC/DRC before and after a change; do not add new errors. Verify part stock/price on the JLCPCB/LCSC page (preferably Basic); do not place orders, pay or upload anything outside.

- The firmware/pin side is also your job: if code is needed, read `code.md` and write it yourself.
