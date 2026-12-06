// Ekip Ayarlar'dan değişince terminaller yeniden başlatmadan uyar (2026-12-05): eklenen rol hemen
// açılır, çıkan rol işi bitince kapanır (iş yarıda kesilmez), modeli değişen rol boştayken aynı
// oturumla yeni modelde açılır. Uçtan uca: gerçek TeamTerminals + claude.exe yerine sahte süreç.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { MODEL_IDS, setupCacheReset } from "@workspace/shared";
import { createLogger } from "../logger";
import { bindLocalTerminal } from "./terminal-server";
import { TeamTerminals } from "./terminals";
import {
  TEAM_NOTICE_SETTLE_MS,
  TeamSettingWatcher,
  currentTeamSetting,
  teamChangeNotice,
} from "./team-setting-watch";

const windows = process.platform === "win32";
const testProcessDir = join(import.meta.dirname, "test-process");

async function wait<T>(fn: () => T | undefined | null | false, ms = 15_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe.skipIf(!windows)("ekip kurulumla eşitlenir (uçtan uca)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-ekip-esitle-"));
  const oldEnv = { ...process.env };
  const setupDir = join(tmp, "kurulum");
  mkdirSync(setupDir, { recursive: true });
  const write = (ekip: Record<string, unknown>) => {
    writeFileSync(join(setupDir, "kurulum.json"), JSON.stringify({ ekip }));
    setupCacheReset();
  };
  afterAll(async () => {
    process.env = oldEnv;
    setupCacheReset();
    await new Promise((r) => setTimeout(r, 500));
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // geçici klasör; sistem temizler
    }
  });

  it("6→8→3→6: eklenen açılır, çıkan işi bitince kapanır, model boştayken değişir", async () => {
    const args = join(tmp, "argumanlar.jsonl");
    process.env.SETUP_DATA = setupDir;
    process.env.WORKSPACE_CLAUDE_EXE = process.execPath;
    process.env.WORKSPACE_CLAUDE_PRE_ARGS = JSON.stringify([
      join(testProcessDir, "fake-claude.mjs"),
    ]);
    process.env.FAKE_CLAUDE_ARGS = args;
    write({ calisanSayisi: 6 });
    const root = join(tmp, "kok");
    mkdirSync(root, { recursive: true });
    const team = new TeamTerminals(
      root,
      join(tmp, "veri"),
      createLogger(join(tmp, "logs"), "t.log"),
      join(tmp, "projects"),
    );
    team.changeQuietMs = 300;
    const open = () =>
      team
        .snapshot()
        .filter((u) => u.open)
        .map((u) => u.id);
    const openings = () =>
      existsSync(args)
        ? readFileSync(args, "utf8")
            .trim()
            .split("\n")
            .map((s) => JSON.parse(s) as string[])
        : [];
    const last = (role: string) => openings().findLast((a) => a[a.indexOf("--name") + 1] === role)!;
    const model = (a: string[]) => a[a.indexOf("--model") + 1];
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `calisan${i + 1}`);
    try {
      team.startAll(true);
      await wait(() => open().length === 6 && openings().length === 6);

      // 6 → 8: iki yeni terminal hemen, yeni oturumla açılır; ötekilere dokunulmaz.
      write({ calisanSayisi: 8, modeller: { calisan8: "sonnet" } });
      expect(team.syncWithSetup().opened).toEqual(["calisan7", "calisan8"]);
      await wait(() => open().length === 8 && openings().length === 8);
      expect(last("calisan8")).toContain("--session-id");
      expect(model(last("calisan8"))).toBe(MODEL_IDS.sonnet55);
      expect(openings()).toHaveLength(8);

      // 8 → 3: açık işi olan çalışan (engel) kapanmaz, `leaving` olarak yayınlanır; diğerleri boşalınca kapanır.
      team.closeBlocker = (role) => (role === "calisan5" ? "has an open task" : null);
      write({ calisanSayisi: 3 });
      await wait(() => {
        team.syncWithSetup();
        return open().length === 4;
      });
      expect(open()).toEqual([...ids(3), "calisan5"]);
      expect(team.leavingRoles()).toEqual(["calisan5"]);
      expect(team.snapshot().find((u) => u.id === "calisan5")).toMatchObject({
        open: true,
        leaving: true,
      });
      expect(team.get("calisan4")).toBeUndefined();
      // Mesaj hâlâ ulaşır (iş yarıda kalmaz).
      expect(team.submit("calisan5", "devam")).toBe(true);
      // İşi bitti: kapanır.
      team.closeBlocker = null;
      await wait(() => team.syncWithSetup().closed.includes("calisan5"));
      expect(open()).toEqual(ids(3));
      expect(team.leavingRoles()).toEqual([]);

      // Ekipte olmayan geçerli kimlik "kapalı" durumu alır (açık pencere, farklı sürümdeki ekip kontrolü).
      const frames: string[] = [];
      const closes: number[] = [];
      const fakeWs = {
        send: (m: string) => frames.push(m),
        close: (code: number) => closes.push(code),
        on: () => {},
      } as unknown as WebSocket;
      expect(bindLocalTerminal(team, "calisan6", fakeWs)).toBe(true);
      expect(JSON.parse(frames[0]!)).toMatchObject({ t: "durum", open: false, acik: false });
      // Bağlantı kapanır ki pencere yeniden denesin (rol o arada eklenmiş olabilir).
      expect(closes).toEqual([1013]);
      expect(bindLocalTerminal(team, "calisan13", fakeWs)).toBe(false);
      expect(bindLocalTerminal(team, "yabanci", fakeWs)).toBe(false);

      // Kapanması beklenirken sayı yeniden artarsa ekipte kalır.
      team.closeBlocker = () => "has an open task";
      write({ calisanSayisi: 2 });
      team.syncWithSetup();
      expect(team.leavingRoles()).toEqual(["calisan3"]);
      write({ calisanSayisi: 3 });
      team.syncWithSetup();
      expect(team.leavingRoles()).toEqual([]);
      expect(open()).toEqual(ids(3));
      team.closeBlocker = null;

      // 3 → 6: geri gelenler yeni oturumla açılır (eski konuşma sürdürülmez).
      const before = openings().length;
      write({ calisanSayisi: 6 });
      expect(team.syncWithSetup().opened).toEqual(["calisan4", "calisan5", "calisan6"]);
      await wait(() => open().length === 6 && openings().length === before + 3);
      expect(last("calisan4")).toContain("--session-id");

      // Model değişimi: boştaki terminal aynı oturumla (--resume) yeni modelde açılır.
      const session = team.sessionOf("calisan2");
      write({ calisanSayisi: 6, modeller: { calisan2: "haiku" } });
      await wait(() => team.syncWithSetup().remodeled.includes("calisan2"));
      await wait(() => model(last("calisan2")) === MODEL_IDS.haiku55 && open().length === 6);
      expect(last("calisan2")).toEqual(expect.arrayContaining(["--resume", session]));
      // Değişmeyen terminal yeniden açılmaz.
      expect(openings().filter((a) => a[a.indexOf("--name") + 1] === "calisan1")).toHaveLength(1);
    } finally {
      team.stopAll();
    }
  }, 60_000);

  it("ayar izleyicisi: model dosyası hemen yazılır; bildirim ayar durulunca tek sefer gider", () => {
    process.env.SETUP_DATA = setupDir;
    const names = { calisan1: "Ada", calisan2: "Bora", calisan3: "Cem", calisan4: "Dora" };
    write({ calisanSayisi: 2, adlar: names });
    const notes: string[] = [];
    let written = 0;
    let now = 1_000_000;
    const w = new TeamSettingWatcher({
      writeModels: () => written++,
      notify: (t) => notes.push(t),
      now: () => now,
    });
    expect(w.tick()).toBeNull();
    // Sayı adım adım artıyor (2→3→4): her adımda dosya yazılır, bildirim gitmez.
    write({ calisanSayisi: 3, adlar: names });
    expect(w.tick()).toBeNull();
    now += 2_000;
    write({ calisanSayisi: 4, adlar: names, modeller: { calisan1: "fable" } });
    expect(w.tick()).toBeNull();
    expect(written).toBe(2);
    // Kapı kapalıyken (kullanıcı arayüzü açmadı) bildirim bekler.
    now += TEAM_NOTICE_SETTLE_MS;
    expect(w.tick(false)).toBeNull();
    const notice = w.tick();
    expect(notice).toContain("joined: Cem (`calisan3`) on Opus 5.5, Dora (`calisan4`) on Opus 5.5");
    expect(notice).toContain("model changed: Ada (`calisan1`) → Fable 5.2");
    expect(notice).toContain("The team is now 4 agents");
    expect(notes).toEqual([notice]);
    expect(w.tick()).toBeNull();
    // Değiştirip geri alınan ayar bildirilmez.
    write({ calisanSayisi: 2, adlar: names, modeller: { calisan1: "fable" } });
    w.tick();
    write({ calisanSayisi: 4, adlar: names, modeller: { calisan1: "fable" } });
    now += TEAM_NOTICE_SETTLE_MS;
    expect(w.tick()).toBeNull();
    write({ calisanSayisi: 3, adlar: names, modeller: { calisan1: "fable" } });
    w.tick();
    now += TEAM_NOTICE_SETTLE_MS;
    expect(w.tick()).toContain("left: Dora (`calisan4`)");
    expect(notes).toHaveLength(2);
  });
});

describe("ekip değişikliği bildirimi", () => {
  it("fark yoksa null", () => {
    const now = currentTeamSetting();
    expect(teamChangeNotice(now, now)).toBeNull();
  });
});
