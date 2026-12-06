// Ağır iş çıktı günlüğü ve sahip çıkarımı ("Arkada ne var" penceresi, 2026-12-03).
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { constants, setPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { deleteOldLogs, validLogName, openLog, logPath } from "./output-log.mjs";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { readHistory } from "./history.mjs";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { DEFAULTS, run, extractOwner } from "./throttle.mjs";

afterEach(() => {
  try {
    setPriority(0, constants.priority.PRIORITY_NORMAL);
  } catch {
    // yetki yoksa geç
  }
});

describe("çıktı günlüğü", () => {
  it("ad yalnız <ms>-<pid>.log; yol geçişi reddedilir", () => {
    expect(validLogName("1796-123.log")).toBe(true);
    expect(validLogName("../x.log")).toBe(false);
    expect(validLogName("1796-123.log/../../a")).toBe(false);
    expect(logPath("..\\a.log", "C:/d")).toBeNull();
    expect(logPath("1-2.log", "C:/d")).toBe(join("C:/d", "1-2.log"));
  });

  it("sınırda bir kez kesildi notu düşer, sonrası yazılmaz", () => {
    const dir = mkdtempSync(join(tmpdir(), "log-"));
    const g = openLog(7, { dir, now: 1000, sinir: 10 })!;
    g.write("12345");
    g.write("678901234");
    g.write("daha");
    g.close();
    const text = readFileSync(join(dir, "1000-7.log"), "utf8");
    expect(text.startsWith("12345")).toBe(true);
    expect(text).toContain("kesildi");
    expect(text).not.toContain("daha");
  });

  it("eskiLoglariSil en yeni n günlüğü tutar, başka dosyaya dokunmaz", () => {
    const dir = mkdtempSync(join(tmpdir(), "log-"));
    for (const n of [1, 2, 3, 4]) writeFileSync(join(dir, `${n}000-1.log`), "x");
    writeFileSync(join(dir, "not.txt"), "x");
    deleteOldLogs(dir, 2);
    expect(readdirSync(dir).sort()).toEqual(["3000-1.log", "4000-1.log", "not.txt"]);
  });
});

describe("sahip çıkarımı (ata zinciri)", () => {
  it("en yakın Claude Code atasının --name'i rol; Workspace süreci sistem; yoksa boş", () => {
    const self = { pid: 1, cmd: "node nazik/cli.mjs calistir -- npm test" };
    expect(
      extractOwner([
        self,
        { pid: 2, cmd: 'bash -c "npm test"' },
        { pid: 3, cmd: "C:\\v\\claude.exe --name calisan4 --model claude-opus-5-5" },
        { pid: 4, cmd: "node --import tsx C:\\w\\apps\\coordinator\\src\\terminaller.ts" },
      ]),
    ).toEqual({ rol: "calisan4" });
    expect(
      extractOwner([
        self,
        {
          pid: 2,
          cmd: '"C:\\node.exe" --import tsx C:\\workspace\\sistem\\apps\\coordinator\\src\\index.ts',
        },
      ]),
    ).toEqual({ kaynak: "sistem" });
    expect(extractOwner([self, { pid: 2, cmd: "pwsh.exe" }, { pid: 3, cmd: "explorer.exe" }])).toEqual(
      {},
    );
    // adsız Claude Code oturumu: rol yok, daha yukarı bakılmaz
    expect(
      extractOwner([
        self,
        { pid: 2, cmd: "claude.exe --model x" },
        { pid: 3, cmd: "x\\apps\\coordinator\\src\\index.ts" },
      ]),
    ).toEqual({});
  });
});

describe("nazik calistir çıktı günlüğü", { timeout: 60_000 }, () => {
  const helper = () => ({
    probe: async () => ({ fullscreen: null, d3dFullscreen: false, games: [], idleMs: 0 }),
    tree: async (pid: number) => [pid],
    suspend: async () => {},
    resume: async () => {},
    limit: async () => {},
    unlimit: async () => {},
    close: () => {},
  });

  it("stdout ve stderr günlüğe yazılır, sıra girişine ve geçmişe günlük adı ve kaynak düşer", async () => {
    const root = mkdtempSync(join(tmpdir(), "nazik-log-"));
    const queue = join(root, "sira");
    const script =
      "process.stdout.write('satir-bir\\n'); process.stderr.write('hata-iki\\n'); setTimeout(() => { process.stdout.write('son-satir\\n'); process.exit(3) }, 300)";
    const code = await run(process.execPath, ["-e", script], {
      cfg: { ...DEFAULTS, sicaklikEsik: 0, aralikSn: 0.05, sakinSn: 0.1 },
      helper: helper(),
      gpu: async () => null,
      queueDir: queue,
      parentPid: 0,
      kaynak: "sistem",
      etiket: "günlük tam test",
      log: () => {},
    });
    expect(code).toBe(3);
    const logDir = join(root, "nazik-log");
    const names = readdirSync(logDir);
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(new RegExp(`^\\d+-${process.pid}\\.log$`));
    const text = readFileSync(join(logDir, names[0]!), "utf8");
    expect(text).toContain("satir-bir");
    expect(text).toContain("hata-iki");
    expect(text).toContain("son-satir"); // exit'ten hemen önceki çıktı da kaybolmaz
    const last = readHistory().at(-1);
    expect(last).toMatchObject({
      etiket: "günlük tam test",
      kaynak: "sistem",
      log: names[0],
      kod: 3,
    });
    expect(existsSync(queue) ? readdirSync(queue).filter((n) => n.endsWith(".json")) : []).toEqual(
      [],
    );
  });
});
