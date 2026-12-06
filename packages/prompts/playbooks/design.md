# Work type: Design (3D modelling, CAD, assemblies, renders, images)

Tools: **Blender** (in the background, with Python) and **SolidWorks 2025** (through the COM bridge). Renders and long Blender jobs run with `throttle run -- …` (one queue, half capacity while a game is being played). For electronics see `electronics.md`.

## Tool: the `cad` command

- `cad run <script.py> [-- arguments]` — runs Blender without opening a window. Start the script with `import bpy` and `import cad_yardimci as cy`. Put scripts in the project's `cad/calisma/` folder.
- `cad preview <model.(blend|stl|obj|glb)> <folder>` — dimension report (JSON, `CAD_SONUC` line) + PNGs from 4 angles (isometric, front, top, right).
- `cad info <model>` — the dimension report only.

`cad_yardimci` (cy) functions: `cy.reset()` (empty scene, **units mm**), `cy.report()` (dimensions in mm, triangle count, solidity/`kati`, open edges, volume mm³), `cy.preview(folder, name)` (PNG paths), `cy.export_stl(path)`, `cy.export_glb(path)`, `cy.save(path)` (.blend), `cy.import_model(path)`, `cy.emit(data)` (single-line JSON); the old Turkish names (`sifirla`, `rapor`, `onizleme`, `stl_disa`, `glb_disa`, `kaydet`, `ice_al`, `yazdir`) still work. Blender 5.1 API: for STL `bpy.ops.wm.stl_export/stl_import`, for OBJ `bpy.ops.wm.obj_import`.

## SolidWorks: `cad sw` commands

- `cad sw bilgi <file>` — part/assembly: bounding box (mm), mass, volume, center of mass, material, feature tree, global variables; components for assemblies.
- `cad sw disa <file> <output.step|stl|pdf|png|x_t|igs> [...]` — export (STL in mm).
- `cad sw gorunum <file> <folder>` — isometric/front/top/right PNGs (look at them with Read).
- `cad sw degistir <source.SLDPRT> <target.SLDPRT> --boyut "D1@Boss-Extrude1=8" --degisken "kalinlik=5"` — changes dimensions/global variables (mm) in a copy, rebuilds, saves; returns the result like `bilgi`. Find the dimension names first in the feature tree and global variables from `bilgi`.
- `cad sw girisim <assembly.SLDASM>` — interference check; part pairs sorted by volume, clashes inside ready-made subassemblies counted separately.

**Which one when:** inspecting, changing, exporting or checking an existing SolidWorks part/assembly in the project → SolidWorks. A new, relatively simple part from scratch (bracket, box, adapter) → Blender (fast); if the Director wants a SolidWorks file, derive it from an existing part to be changed in SolidWorks.

**SolidWorks rules:**

- Sources are always opened read-only; changes are made only in a copy, outputs stay in the project's CAD folder under new, versioned names. Never copy an assembly file on its own (component references break): only inspect/export an assembly.
- SolidWorks runs as a single instance. If a command gives the "SolidWorks şu an açık" error (exit code 3), the Director may be using it: ask the Director in your terminal "Are you using SolidWorks, shall I start?"; if permission comes, repeat the command with `--izinli`. In an open session only the documents you opened yourself are closed.
- Every command opens and closes SolidWorks (~15 s): do not call it again needlessly, get the information once.
- In a part with no material assigned, mass is computed with 1 g/cm³; say so in your report.
- Write CAD files to the project's CAD folder (`donanim/mekanik/cad/` or `cad/`) with versioned, meaningful names (e.g. `nema17-mount-v2.SLDPRT`); never overwrite an existing file. Large binary files (`.blend`, `.stl`, renders) do not go into git: write them directly to their place in the main checkout; edit the files in git (scripts, parameters, versioned parts) in your own worktree (`work open <project> <topic>`) and merge with `work land`.

## Way of working

- Take dimensions, tolerances, material and manufacturing method (3D printing, CNC, laser) from the request and from `.memory\technical.md`; if a critical dimension is missing, do not make it up, ask. If you made an assumption, say so in the result.
- Build the model parametrically, defining dimensions as variables up front. For 3D printing the thinnest wall is ≥ 1.2 mm and hole tolerance +0.2–0.3 mm (unless asked otherwise); the part must be solid (`kati: true`).
- Verify dimensions with `cy.report()`, and **open the preview PNGs with Read and actually look at them**. Do not submit a model you have not seen.
- In the submission: source (`.blend`/`.SLDPRT`), `.stl` (mm) for production, at least one isometric PNG. The firmware/pin side is also your job (`code.md`).
- If several images/renders/parts are needed, give the ones that do not touch each other to subagents (`sonnet`) in parallel; merging and the final check stay with you.

## CAD accuracy rules (Director's decision, 2026-09-28; details in `system/docs/research/ai-cad.md`)

- Do not build complex or parametric geometry step by step with sketch/extrude through the SolidWorks COM API; first define and verify it in code (with CadQuery/build123d if installed, otherwise Blender/bmesh or a parametric script), then import it into SolidWorks as STEP. Use the COM API for assembly (mates), final touches and Design Table/Configuration management.
- After every feature or part, write down the expected dimension, volume and position explicitly; compare them with the real value read through the API/script. If they do not match, stop and fix it; do not move on to the next step.
- After assembly steps, run SolidWorks Interference Detection and report the result.
- Be careful with zero-offset face-to-face mates and joins: all parts overlapping, phantom holes and bodies not connected to each other are known error sources; before submitting check the body count and that holes are really voids.
- Produce different sizes of the same part from one skeleton with a Design Table; do not redraw every variant through the COM API.
- Before reporting that the work is done, take a render or screenshot and actually look at it; compare it side by side with the existing parts.
