// Taslak temizliği: onaylı taslak 7 gün, terk edilmiş taslak 30 gün sonra; açık kart, .kalici ve tiktok korunur.
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PERSISTENT_STAMP,
  APPROVAL_STAMP,
  topicFolder,
  stampApproval,
  clearDrafts,
} from "./draft-cleanup";

const DAY = 24 * 60 * 60_000;
let temporary: string;
const now = new Date("2026-10-10T12:00:00Z");

function draft(name: string, daysAgo: number, file = "a.png"): string {
  const d = join(temporary, name);
  mkdirSync(d, { recursive: true });
  const f = join(d, file);
  writeFileSync(f, "x");
  const t = new Date(now.getTime() - daysAgo * DAY);
  utimesSync(f, t, t);
  utimesSync(d, t, t);
  return d;
}

beforeEach(() => {
  temporary = mkdtempSync(join(tmpdir(), "gecici-"));
});
afterEach(() => {
  rmSync(temporary, { recursive: true, force: true });
});

describe("taslak temizliği", () => {
  it("konuKlasoru yalnız taslak klasörünün içindeki ilk düzeyi verir", () => {
    const d = draft("ofis-v5", 0);
    expect(topicFolder(temporary, join(d, "alt", "kare.png"))).toBe(d);
    expect(topicFolder(temporary, "C:/baska/yer.png")).toBeNull();
    expect(topicFolder(temporary, "http://localhost:3000")).toBeNull();
  });

  it("onaylı taslağı 7 gün sonra, terk edilmişi 30 gün sonra siler; gerisine dokunmaz", async () => {
    const approved = draft("onayli", 1);
    stampApproval(temporary, join(approved, "a.png"), now);
    const oldApproval = draft("eski-onay", 10);
    writeFileSync(join(oldApproval, APPROVAL_STAMP), "x");
    const t = new Date(now.getTime() - 8 * DAY);
    utimesSync(join(oldApproval, APPROVAL_STAMP), t, t);
    const abandon = draft("terk", 40);
    const fresh = draft("yeni", 5);
    // İçinde yeni dosya olan eski klasör terk sayılmaz.
    const innerNew = draft("ic-yeni", 40);
    mkdirSync(join(innerNew, "alt"));
    writeFileSync(join(innerNew, "alt", "b.png"), "y");
    const persistent = draft("kalici", 90);
    writeFileSync(join(persistent, PERSISTENT_STAMP), "");
    utimesSync(join(persistent, PERSISTENT_STAMP), new Date(0), new Date(0));
    const tiktok = draft("tiktok", 90);
    const openCard = draft("acik-kart", 90);
    const oldFile = join(temporary, "not.md");
    writeFileSync(oldFile, "x");
    utimesSync(oldFile, new Date(0), new Date(0));

    const r = await clearDrafts(temporary, {
      simdi: now,
      korunan: [join(openCard, "a.png"), "http://localhost:3000"],
    });
    expect(r.deleted.sort()).toEqual([oldFile, oldApproval, abandon].sort());
    for (const k of [approved, fresh, innerNew, persistent, tiktok, openCard])
      expect(existsSync(k)).toBe(true);
  });
});
