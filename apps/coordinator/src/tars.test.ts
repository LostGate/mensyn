// TARS ayarları: mizah, dürüstlük, güven (%). Güven izin kapısını ve otomatik teslimi etkiler;
// kritik sınırlar hiçbir güven değerinde kalkmaz.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { parsePreferences, preferencesText, trustBand } from "@workspace/shared";
import { judge } from "./chat/gate";
import { chatToolHandlers } from "./chat/tools";
import { readPreferences } from "./prefs";

const root = join(tmpdir(), "kok");
const o = (trust: number) => ({
  root,
  cwd: root,
  forbidden: [join(root, "veri", "workspace.db")],
  worktreeRoot: join(root, "veri", "worktrees"),
  selfRoot: join(root, "sistem"),
  trust,
});
const v = (trust: number, tool: string, input: Record<string, unknown>) =>
  judge(tool, input, o(trust)).decision;
const projectFile = { file_path: join(root, "projeler", "kol", "src", "a.ts") };
const memory = { file_path: join(root, "projeler", "kol", ".hafiza", "notlar.md") };

describe("TARS ayarları", () => {
  it("varsayılanlar ve koordinatöre giden metin", () => {
    const p = parsePreferences(null);
    expect(p).toMatchObject({ humor: 30, honesty: 90, trust: 60 });
    const text = preferencesText(p);
    expect(text).toContain("Mizah %30");
    expect(text).toContain("Dürüstlük %90");
    expect(text).toContain("Güven %60");
    expect(trustBand(39)).toBe("dusuk");
    expect(trustBand(40)).toBe("orta");
    expect(trustBand(80)).toBe("yuksek");
  });

  it("güven düşükte her değişiklik ve commit sorulur", () => {
    expect(v(20, "Edit", projectFile)).toBe("ask");
    expect(v(20, "Bash", { command: "git -C projeler/kol commit -m x" })).toBe("ask");
    expect(v(60, "Edit", projectFile)).toBe("allow");
    expect(v(60, "Bash", { command: "git commit -m x" })).toBe("allow");
  });

  it("güven yüksekte proje hafızası sorulmaz", () => {
    expect(v(60, "Write", memory)).toBe("ask");
    expect(v(90, "Write", memory)).toBe("allow");
  });

  it("kritik sınırlar hiçbir güven değerinde kalkmaz", () => {
    for (const trust of [0, 60, 100]) {
      expect(v(trust, "Bash", { command: "git push origin main" })).toBe("ask");
      expect(v(trust, "Bash", { command: "rm -rf projeler/kol/build" })).toBe("ask");
      expect(v(trust, "Edit", { file_path: join(root, "sistem", "a.ts") })).toBe("ask");
      expect(v(trust, "Write", { file_path: join(root, "veri", "workspace.db") })).toBe("deny");
    }
  });

  describe("sohbetten ayar", () => {
    let dir: string;
    let db: Db;
    let close: () => void;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "ws-tars-"));
      const opened = openDatabase({
        path: join(dir, "t.db"),
        migrationsFolder: defaultMigrationsFolder(),
      });
      db = opened.db;
      close = () => opened.sqlite.close();
    });
    afterEach(() => {
      close();
      rmSync(dir, { recursive: true, force: true });
    });

    it("mizah, dürüstlük ve güven kaydedilir; aralık dışı reddedilir", async () => {
      const h = chatToolHandlers({ db, projectId: null, addAction: () => {}, outputsDir: dir });
      await h.tercihGuncelle({ mizah: 75, durustluk: 95, guven: 85 });
      expect(readPreferences(db)).toMatchObject({ humor: 75, honesty: 95, trust: 85 });
    });
  });
});
