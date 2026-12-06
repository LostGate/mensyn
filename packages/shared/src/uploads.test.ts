import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BLOCKED_UPLOAD, resolveUpload, safeFileName, uploadsDir } from "./uploads";

describe("sohbet ekleri", () => {
  it("dosya adı güvenli hâle gelir", () => {
    expect(safeFileName("..\\..\\windows\\system.ini")).toBe("system.ini");
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName('kart<1>:"v2".jpg')).toBe("kart_1___v2_.jpg");
    expect(safeFileName("...")).toBe("dosya");
    expect(safeFileName("Montaj plakası (son).STEP")).toBe("Montaj plakası (son).STEP");
  });

  it("çalıştırılabilir dosyalar reddedilir", () => {
    expect(BLOCKED_UPLOAD.test("kurulum.EXE")).toBe(true);
    expect(BLOCKED_UPLOAD.test("betik.ps1")).toBe(true);
    expect(BLOCKED_UPLOAD.test("kart.stl")).toBe(false);
  });

  it("yol yükleme klasörünün dışına çıkamaz", () => {
    const root = uploadsDir(join("C:", "Workspace", "veri", "workspace.db"));
    expect(root).toBe(join("C:", "Workspace", "veri", "yuklemeler"));
    expect(resolveUpload(root, "2026-09/ab-kart.jpg")).toBe(join(root, "2026-09", "ab-kart.jpg"));
    expect(resolveUpload(root, "../workspace.db")).toBeNull();
    expect(resolveUpload(root, "2026-09/../../push-anahtar.json")).toBeNull();
    expect(resolveUpload(root, "")).toBeNull();
  });
});
