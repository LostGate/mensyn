import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listDeliveries, type DeliveryRoot } from "./deliveries";
import { contentTime, type SubmitRecord } from "./delivery-record";

describe("teslim içerik kaydı", () => {
  let dir: string;
  let record: string;
  let root: DeliveryRoot;
  const old = new Date("2026-09-27T10:00:00Z");
  const today = new Date("2026-10-12T13:18:00Z");
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "teslim-kaydi-"));
    mkdirSync(join(dir, "repo", "teslim"), { recursive: true });
    record = join(dir, "teslim-kaydi.json");
    root = { key: "sistem", name: "Workspace", accentColor: null, repoPath: join(dir, "repo") };
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const file = (name: string, content: string, time: Date) => {
    const f = join(dir, "repo", "teslim", name);
    writeFileSync(f, content);
    utimesSync(f, time, time);
  };

  it("git aynı içerikle yeniden yazınca tarih eski kalır (yeni sayılmaz); içerik değişince yeni tarih", () => {
    file("Orkestrator_Raporu.pdf", "rapor v1", old);
    expect(listDeliveries([root], record)[0]?.modifiedAt).toBe(old.toISOString());

    file("Orkestrator_Raporu.pdf", "rapor v1", today); // checkout/rebase: içerik aynı, tarih bugün
    expect(listDeliveries([root], record)[0]?.modifiedAt).toBe(old.toISOString());

    const later = new Date("2026-10-12T15:00:00Z");
    file("Orkestrator_Raporu.pdf", "rapor v2", later); // gerçek değişiklik
    expect(listDeliveries([root], record)[0]?.modifiedAt).toBe(later.toISOString());
  });

  it("silinen dosya kayıttan düşer; kayıt yoksa diskteki tarih kullanılır", () => {
    file("a.pdf", "a", old);
    file("b.pdf", "b", old);
    listDeliveries([root], record);
    rmSync(join(dir, "repo", "teslim", "b.pdf"));
    listDeliveries([root], record);
    expect(Object.keys(JSON.parse(readFileSync(record, "utf8")))).toEqual(["sistem/a.pdf"]);
    file("a.pdf", "a", today);
    expect(listDeliveries([root], null)[0]?.modifiedAt).toBe(today.toISOString());
  });

  it("boyut ve tarih aynıysa özet yeniden hesaplanmaz", () => {
    const k: SubmitRecord = {};
    let counter = 0;
    const summary = () => (counter++, "x");
    const st = { size: 3, mtimeMs: 1, mtime: old };
    contentTime(k, "a", "yok", st, summary);
    contentTime(k, "a", "yok", st, summary);
    expect(counter).toBe(1);
  });
});
