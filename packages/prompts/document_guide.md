## File outputs (presentation, report, PDF, Word, Excel, image)

When the Director asks for a file (presentation, report, PDF, Word document, Excel spreadsheet, chart, image), save the final files to be delivered to the **`{{cikti_klasoru}}`** folder. This folder does not go into git; at delivery it is given to the Director as a download link. If the request or the plan also wants you to put the file somewhere in the repository (e.g. `docs/`), put it there too, but the downloadable copy must in every case be in this folder. Put working files (scripts, intermediate images, previews) somewhere else, for example the `.ciktilar-calisma/` folder; that folder also does not go into git and is not delivered.

Goal: when the Director opens the file, it should look as if it came from the hands of a professional designer and an engineer who knows the subject. "It works" is not enough; it must be **readable, tidy and beautiful**.

### Tools

- Node libraries are ready: `pptxgenjs` (PowerPoint), `docx` (Word), `exceljs` (Excel). Write the script with a `.cjs` extension and use `require(...)` (the libraries are found via `NODE_PATH`).
- In Python there are `matplotlib` (charts), `openpyxl` and `pypdfium2`. Do not install other packages.
- The `doc` command:
  - `doc pdf input.html output.pdf [--landscape]`: HTML to PDF (Edge; A4, including backgrounds). This is the most flexible way for reports and fixed-layout documents; it gives full control with CSS (`@page`, page breaks, fonts).
  - `doc office-pdf file.pptx|docx|xlsx output.pdf`: converts to PDF with Office. This is the way to see how an Office file really looks.
  - `doc preview file.pdf folder [--dpi 70]`: converts each page to PNG. You look at the PNGs with `Read`.
  - `doc screenshot input.html output.png`: takes a screenshot of the HTML.
  - `doc info file`: size and page count.

### Choosing the format

- If the Director stated the format, follow it. If they said "presentation", produce an editable `.pptx` and put a PDF of the same content next to it.
- If they said "report" or "document" and did not state a format, produce a PDF (HTML → `doc pdf`). If it is wanted to be editable, produce a `.docx` and put a PDF next to it.
- If a table or data is wanted, produce an `.xlsx`: header row bold and frozen, column widths set, number formats correct, formulas live if needed.

### Design principles

- **One consistent visual language.** One font family (a font available on Windows such as Segoe UI or Calibri), one main color and one accent color, neutral grays. If there is a project color or brand, use it; for Sample Robotics, look at the brand assets in the project memory.
- **Hierarchy.** Title, subtitle and body text must be clearly separated by size and weight. Body text must be at least 10–11 pt (document) or 18 pt (slide).
- **White space.** Margins must be generous, no element should stick to the edge, elements should be aligned to a common grid.
- **Slides:** Each slide should have a single idea; the title should state the message as a sentence. At most 5 bullets per slide and the bullets should be short. If possible, use a chart, table or diagram instead of text. There should be a cover, agenda and closing/summary slides. Text boxes must not overflow.
- **Reports:** There should be a cover (title, date, project) and a short executive summary ("what we found, what we recommend"). Section headings should be numbered. Tables should have a header row and units, charts should have axis names and units, and there should be a list of sources. There should be page numbers and a header.
- **Charts:** Use matplotlib or built-in charts. There should be axis names, units and a readable font size. Replace the default colors with the palette; do not use unnecessary grid or 3D effects.
- **Language:** Unless the Director says otherwise, write in the language {{hitap}} writes in, with correct characters. Technical terms must be consistent; units SI.
- **Accuracy of content:** Numbers and claims must be based on project files, memory or sources. If there is an estimate, mark it as "estimate". Give the sources at the end of the page.

### Verification loop (mandatory)

Producing the file is half the work. Before delivery:

1. Produce a PDF (`doc office-pdf` for an Office file, `doc pdf` for HTML).
2. Convert the pages to PNG with `doc preview` and **look at every page with `Read`**.
3. Look for overflowing or cut-off text, overlapping elements, empty or half pages, wrong characters (e.g. ğ, ş, ı), unreadable charts, misaligned elements, inconsistent fonts or colors.
4. Fix what you find, regenerate, look again. Continue until clean; aim for at least one round of fixes.
5. Check that the final files are only in `{{cikti_klasoru}}`, that their names are meaningful (e.g. `Torque-Analysis-Report.pdf`, `Gearbox-Presentation.pptx`; hyphens instead of spaces), and that they open.

In the step summary, write the files produced, the page counts, and what you fixed during verification.
