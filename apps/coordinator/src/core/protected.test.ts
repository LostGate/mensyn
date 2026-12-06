import { describe, expect, it } from "vitest";
import { isProtectedPath, protectedChanges } from "./protected";

describe("korumalı çekirdek", () => {
  it("sınırlar, onay akışı, betikler ve listenin kendisi korumalıdır", () => {
    expect(isProtectedPath("apps/coordinator/src/core/limits.ts")).toBe(true);
    expect(isProtectedPath("apps/coordinator/src/core/protected.ts")).toBe(true);
    expect(isProtectedPath("apps/coordinator/src/pipeline/gate.ts")).toBe(true);
    expect(isProtectedPath("apps/web/src/app/api/approvals/[id]/route.ts")).toBe(true);
    expect(isProtectedPath("scripts/update.ps1")).toBe(true);
    expect(isProtectedPath("CLAUDE.md")).toBe(true);
    expect(isProtectedPath(".\\apps\\coordinator\\src\\claude\\client.ts")).toBe(true);
  });
  it("sıradan arayüz ve belge değişiklikleri korumalı değildir", () => {
    expect(isProtectedPath("apps/web/src/lib/strings.ts")).toBe(false);
    expect(isProtectedPath("docs/kullanim.md")).toBe(false);
    expect(isProtectedPath("apps/coordinator/src/pipeline/execute.ts")).toBe(false);
    expect(isProtectedPath("CLAUDE.md.bak")).toBe(false);
  });
  it("değişen dosyalardan korumalıları ayıklar", () => {
    expect(
      protectedChanges(["docs/a.md", "apps/coordinator/src/core/limits.ts", "scripts/start.ps1"]),
    ).toEqual(["apps/coordinator/src/core/limits.ts", "scripts/start.ps1"]);
  });
});
