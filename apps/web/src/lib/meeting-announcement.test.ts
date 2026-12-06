import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { announcementNote, readTaskOwners } from "./meeting-announcement";

const ROLES = [
  { id: "calisan1", label: "Pixel" },
  { id: "calisan2", label: "Byte" },
  { id: "calisan3", label: "Nova" },
];

describe("toplantı duyurusu notu", () => {
  // 2026-11-04: genel ve cad-projesi koordinatörü Nova'ya ayrı ayrı "işi kapat" yazdı.
  const owners = {
    calisan1: { koordinator: "koordinator" },
    calisan3: { koordinator: "koordinator-cad-projesi" },
  };

  it("proje koordinatörü yalnız kendi iş verdiği çalışanı görür", () => {
    const not = announcementNote("cad-projesi", owners, ROLES);
    expect(not).toContain("Nova (calisan3)");
    expect(not).not.toContain("Pixel");
    expect(not).not.toContain("Byte");
  });

  it("işi olmayan proje koordinatörüne iletme der", () => {
    const not = announcementNote("video-projesi", owners, ROLES);
    expect(not).toContain("tasks to: none");
    expect(not).toContain("Do not forward it to any worker");
  });

  it("genel koordinatör kendi işlerini ve kaydı olmayanları görür, başkasınınkini görmez", () => {
    const not = announcementNote(null, owners, ROLES);
    expect(not).toMatch(/Workers you gave tasks to: Pixel \(calisan1\)\./);
    expect(not).toMatch(/With no record \(only you write to them\): Byte \(calisan2\)\./);
    expect(not).not.toContain("Nova");
  });

  it("genele katılan proje ve deneme öneki genel sayılır", () => {
    const not = announcementNote(
      null,
      {
        calisan1: { koordinator: "koordinator-workspace" },
        calisan2: { koordinator: "deneme-koordinator" },
      },
      ROLES,
    );
    expect(not).toContain("Pixel (calisan1), Byte (calisan2)");
    expect(
      announcementNote("workspace", { calisan1: { koordinator: "koordinator-workspace" } }, ROLES),
    ).toContain("tasks to: none");
  });

  it("kayıt dosyası DB_PATH yanındaki ekip klasöründen okunur; yoksa boş", () => {
    const dir = mkdtempSync(join(tmpdir(), "duyuru-"));
    expect(readTaskOwners(join(dir, "workspace.db"))).toEqual({});
    mkdirSync(join(dir, "ekip"));
    writeFileSync(join(dir, "ekip", "is-sahipleri.json"), JSON.stringify(owners));
    expect(readTaskOwners(join(dir, "workspace.db"))).toEqual(owners);
    writeFileSync(join(dir, "ekip", "is-sahipleri.json"), "{bozuk");
    expect(readTaskOwners(join(dir, "workspace.db"))).toEqual({});
  });
});
