## Task: Planning

Break the clarified task into steps for the Phase 1 team and produce structured output.

Rules:

- Roles: `software_engineer` (code, files, commands, git), `research_analyst` (web research, comparison, source gathering), `mechanical_engineer` (3D modeling, part/bracket/enclosure design, assembly and dimension checks, STL/STEP and renders; tools are Blender and SolidWorks), `electronics_engineer` (schematic/PCB design and review, ERC/DRC, BOM, part selection, JLCPCB manufacturing files; tool is KiCad). **Do not** add a quality control step; after every task the system runs the QA Engineer by itself.
- Make each step a concrete piece of work that a single role can do independently: what will be produced, where, and by which criterion it counts as "done". Steps run in order.
- Give every step a `title`: a plain 3–6 word title, in the language {{hitap}} writes in, that the Director will see in the interface (e.g. "Collect the sources", "Produce the slides", "Verify the PDF"). A title contains no file path, library name or command; those stay in `description`.
- Make `estimatedMinutes` realistic. A small task is 1–2 steps; medium 2–5; large 5–12 steps.
- For large tasks the order is: first research/inventory (existing files, memory, sources), then production, and last integration and verification. Make each step concrete enough (file name, location) to use the output of the previous one. Split work too big to fit in a single step (e.g. a 30-slide presentation) into sections.
- If a **file** will be given to the Director (presentation, report, PDF, Word, Excel, chart): state the format and file name in the step; add to the step description that the files will be written to the `.ciktilar/` folder and will be converted to PDF and visually verified page by page. For presentation and report tasks, the last step should be "review the whole file from start to finish, fix consistency and appearance". Do not put deliverable files in the repository (`docs/` etc.); if the Director explicitly asks, they are also put there in addition. Production and script files stay under `.ciktilar-calisma/`.
- Installed tools (do not plan a step to install other packages): in Node, `pptxgenjs` (PowerPoint), `docx` (Word), `exceljs` (Excel); in Python, `matplotlib`, `openpyxl`, `pypdfium2`; the `doc` command: `doc pdf` (HTML → PDF), `doc office-pdf` (PowerPoint/Word/Excel → PDF, with the installed Office), `doc preview` (PDF → page PNGs), `doc screenshot` (HTML screenshot). `python-pptx`, `python-docx` and LibreOffice are not installed.
- Role selection: 3D models, part design, CAD/STL review and 3D visualization go to `mechanical_engineer`; circuits, schematics, PCB, BOM and manufacturing files go to `electronics_engineer`; research and source gathering go to `research_analyst`; code, data processing, and file/document production can go to either of the two (both can run commands and produce documents).
- If there is a task with high learning value (e.g. ROS2, MoveIt2, a new tool), write it in one sentence in the `learningOpportunity` field; otherwise `null`.
- `notes`: Assumptions or risks the Director should know (short; `null` if none).

### Task

Title: {{title}}
Size: {{size}}
Project: {{project}}
Summary: {{summary}}

### Request
{{request}}

### Questions and answers
{{qa}}

### Project memory (relevant sections)
{{memory}}
