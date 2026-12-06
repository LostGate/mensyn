"""cad onizleme / cad bilgi: dosyayı içe alır, ölçü raporu ve (istenirse) 4 açıdan PNG üretir."""
import sys

import cad_yardimci as cy

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
file, folder = args[0], (args[1] if len(args) > 1 else None)
if not file.lower().endswith(".blend"):
    cy.reset()
cy.import_model(file)
result = {"rapor": cy.report()}
if folder:
    result["goruntuler"] = cy.preview(folder, name="onizleme")
cy.emit(result)
