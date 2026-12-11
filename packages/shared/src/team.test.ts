import { describe, expect, it } from "vitest";
import { MODEL_IDS } from "./models";
import {
  workerNames,
  workerCount,
  OLD_ROLES,
  GENERAL_COORDINATOR_MODEL,
  teamRoleList,
  terminalRoleList,
  roleLabel,
  roleIdentity,
} from "./team";

describe("genel çalışanlar", () => {
  it("koordinatör + 6 eş çalışan; hepsi Opus, aynı istem", () => {
    expect(teamRoleList().map((r) => r.id)).toEqual([
      "koordinator",
      "calisan1",
      "calisan2",
      "calisan3",
      "calisan4",
      "calisan5",
      "calisan6",
    ]);
    expect(terminalRoleList()).toHaveLength(workerCount());
    for (const r of terminalRoleList()) {
      expect(r).toMatchObject({
        model: r.id === "calisan6" ? MODEL_IDS.fable52 : MODEL_IDS.opus,
        prompt: "calisan",
      });
      expect(r.label.startsWith(workerNames()[Number(r.id.slice(-1)) - 1]!)).toBe(true);
    }
  });

  it("eski uzman adları sırayla yeni çalışanlara gider (geçiş takma adı)", () => {
    expect(Object.values(OLD_ROLES)).toEqual(terminalRoleList().map((r) => r.id));
    expect(roleIdentity("mekanik")).toBe("calisan4");
    expect(roleIdentity("arge")).toBe("calisan6");
    expect(roleIdentity("calisan2")).toBe("calisan2");
    expect(roleLabel("yazilim3")).toBe("Nova");
    expect(roleLabel("koordinator")).toBe("Koordinatör");
  });

  it("görünen adlar tek yerden; oturum adları değişmez", () => {
    expect(terminalRoleList().map((r) => r.label)).toEqual([
      "Pixel",
      "Byte",
      "Nova",
      "Luna",
      "Bolt",
      "Mochi",
    ]);
    expect(new Set(workerNames()).size).toBe(workerCount());
    expect(roleLabel("calisan6")).toBe("Mochi");
    // Model adda değil, ayrı etikette (veri: rolün modeli).
    expect(terminalRoleList().find((r) => r.id === "calisan6")!.model).toBe("claude-fable-5-2");
  });

  it("bilinmeyen kimlik olduğu gibi döner", () => {
    expect(roleLabel("yok")).toBe("yok");
    expect(roleIdentity("yok")).toBe("yok");
  });
});

describe("genel koordinatör modeli", () => {
  it("genel koordinatör Opus 5.5, proje koordinatörü rolün modelinde (Opus 5.5)", () => {
    expect(GENERAL_COORDINATOR_MODEL).toBe("claude-opus-5-5");
    expect(teamRoleList().find((r) => r.id === "koordinator")!.model).toBe("claude-opus-5-5");
  });
});

describe("kurulumsuz ekip", () => {
  it("ayar yoksa adlar 'Çalışan n', zor iş çalışanı yok (hepsi Opus)", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { setupCacheReset: setupCacheReset } = await import("./kurulum");
    const previous = process.env.SETUP_DATA;
    const empty = mkdtempSync(join(tmpdir(), "kurulum-bos-"));
    process.env.SETUP_DATA = empty;
    setupCacheReset();
    try {
      expect(workerNames()).toEqual([
        "Çalışan 1",
        "Çalışan 2",
        "Çalışan 3",
        "Çalışan 4",
        "Çalışan 5",
        "Çalışan 6",
      ]);
      expect(roleLabel("calisan6")).toBe("Çalışan 6");
      expect(terminalRoleList().every((r) => r.model === MODEL_IDS.opus)).toBe(true);
    } finally {
      process.env.SETUP_DATA = previous;
      setupCacheReset();
      rmSync(empty, { recursive: true, force: true });
    }
  });
});
