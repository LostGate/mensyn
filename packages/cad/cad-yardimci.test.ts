import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Blender yokken cad_yardimci'yi bpy/bmesh/mathutils taslaklarıyla içe aktarıp eski adların takma ad olduğunu denetler.
const folder = dirname(fileURLToPath(import.meta.url));
const py = spawnSync("python", ["-c", "print(1)"], { encoding: "utf8", windowsHide: true });
const pythonVar = py.status === 0;

const script = `
import sys, types
for ad in ("bpy", "bmesh", "mathutils"):
    sys.modules[ad] = types.ModuleType(ad)
sys.modules["mathutils"].Vector = object
sys.path.insert(0, sys.argv[1])
import cad_yardimci as cy
pairs = [("sifirla","reset"),("rapor","report"),("onizleme","preview"),("stl_disa","export_stl"),
         ("glb_disa","export_glb"),("kaydet","save"),("ice_al","import_model"),("yazdir","emit")]
assert all(getattr(cy, o) is getattr(cy, n) for o, n in pairs)
import io, contextlib
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    cy.yazdir(veri={"a": 1})
assert buf.getvalue().startswith("CAD_SONUC "), buf.getvalue()
try:
    cy.emit(data=1, veri=2)
    raise SystemExit("expected TypeError")
except TypeError:
    pass
print("OK")
`;

describe.skipIf(!pythonVar)("cad_yardimci eski adlar", () => {
  it("eski işlev adları ve anahtar sözcükler çalışır", () => {
    const r = spawnSync("python", ["-I", "-c", script, folder], {
      encoding: "utf8",
      windowsHide: true,
    });
    expect(r.stderr).toBe("");
    expect(r.stdout.trim()).toBe("OK");
  });
});
