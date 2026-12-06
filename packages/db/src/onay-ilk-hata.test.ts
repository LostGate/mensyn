import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import {
  FIRST_ERROR_TITLE,
  approvalOpen,
  approvalFind,
  approvalCoordinatorMerged,
  approvalCoordinatorHandOver,
} from "./onay";

describe("birleşmeme nedeni", () => {
  let dir: string;
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("koordinatör sonradan birleştirince ilk hata sonuçta kalır", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const k = approvalOpen(db, {
      baslik: "x",
      ozet: "y",
      eylem: "birlestir",
      dal: "a/b",
      worktree: dir,
      commit: "abc",
    });
    approvalCoordinatorHandOver(db, k.id, "main ile çakışma\nÇakışan dosyalar:\napps/x.ts");
    approvalCoordinatorMerged(db, k.id, [], "1 commit main'e birleştirildi");
    let result: string;
    try {
      result = approvalFind(db, k.id)!.result!;
    } finally {
      sqlite.close();
    }
    expect(result).toContain("Main'e birleşti");
    expect(result).toContain(FIRST_ERROR_TITLE);
    expect(result).toContain("Çakışan dosyalar:\napps/x.ts");
  });
});
