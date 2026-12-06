import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PathError,
  openPathRecords,
  openDatabase,
  pathMap,
  pathSummary,
  type Db,
} from "@workspace/db";
import { exampleMigrationsFolder } from "@workspace/db/migrations";
import { pathArguments, pathCommand } from "./roadmap";

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "yol-cli-"));
  const o = openDatabase({ path: join(dir, "t.db"), migrationsFolder: exampleMigrationsFolder() });
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

describe("yol CLI", () => {
  it("ayrıştırır: konum ve seçenekler", () => {
    const r = pathArguments(["p", "1.2", "bitti", "--is", "5"]);
    expect(r.location).toEqual(["p", "1.2", "bitti"]);
    expect(r.bayrak.get("is")).toBe("5");
    expect(() => pathArguments(["--x"])).toThrow(PathError);
    expect(() => pathArguments(["--is"])).toThrow(PathError);
  });

  it("goster: [x]/[ ] işaretleri ve şu anki aşama", () => {
    const s = pathCommand(db, ["goster", "robot-projesi"]);
    expect(s).toContain("Progress: 6/19");
    expect(s).toContain("Now: 3. Aşama 3 (3/4)");
    expect(s).toContain("[x] 3.1 Madde 3.1");
    expect(s).toContain("[ ] 3.4 Madde 3.4");
    expect(s).toContain("6. Aşama 6 [queued]");
    expect(s).toContain("(yonetici)");
  });

  it("madde, aşama, takildi, karar, kapat", () => {
    pathCommand(db, ["madde", "robot-projesi", "3.4", "bitti", "--is", "42"]);
    const h = pathMap(db, "robot-projesi")!;
    expect(pathSummary(h).kapanan).toBe(7);
    expect(h.asamalar[2]!.items[3]!.isNo).toBe(42);
    expect(h.asamalar[2]!.status).toBe("bitti");
    pathCommand(db, ["madde", "robot-projesi", "3.4", "geri"]);
    expect(pathSummary(pathMap(db, "robot-projesi")!).kapanan).toBe(6);
    expect(pathCommand(db, ["asama", "robot-projesi", "2", "bitir"])).toMatch(/^Warning/);
    const msg = pathCommand(db, ["takildi", "robot-projesi", "bir engel", "--asama", "2"]);
    const id = msg.replace("Record added: ", "");
    expect(openPathRecords(db).some((k) => k.id === id && k.asamaSira === 2)).toBe(true);
    pathCommand(db, ["kapat", id]);
    expect(openPathRecords(db).some((k) => k.id === id)).toBe(false);
    expect(pathCommand(db, ["karar", "robot-projesi", "soru?"])).toMatch(/^Record added/);
    expect(() => pathCommand(db, ["madde", "robot-projesi", "x", "bitti"])).toThrow(PathError);
    expect(() => pathCommand(db, ["bilinmeyen"])).toThrow(PathError);
  });
});
