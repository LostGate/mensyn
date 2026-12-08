// ekip sifirla: çalışan/işi olan üyeden önce devir notu, commit'lenmemiş değişiklikte ret, boştakinde
// rolün oturumu yeni oturumla açılır. Uçtan uca: gerçek terminal sunucusu (sahte ekip) + gerçek komut.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { Logger } from "../logger";
import { awarenessPath, type StatusView } from "../team/awareness-run";
import { TOKEN_TITLE, openTerminalServer } from "../team/terminal-server";
import type { TeamTerminals } from "../team/terminals";
import { HANDOVER_MESSAGE, HANDOVER_MIN_MS, kirliCalismalar, reset, resetDecision } from "./team";

type Member = StatusView["uyeler"][number];
const member = (o: Partial<Member>): Member => ({
  id: "calisan1",
  label: "Çalışan 1",
  durum: "bosta",
  sonEtkinlik: "2026-10-18T13:00:00.000Z",
  isler: [],
  ...o,
});
const is = { proje: "sistem", ozet: "iş", verildi: "2026-10-18T12:00:00.000Z" };
const clean = { kirli: [], handoverRequested: null };

describe("sıfırlama kararı", () => {
  it("boşta ve işsiz → sıfırla; kapalı → ret", () => {
    expect(resetDecision(member({}), clean)).toEqual({ tur: "sifirla" });
    expect(resetDecision(member({ durum: "kapali" }), clean).tur).toBe("reddet");
  });

  it("çalışan ya da elinde iş olan → önce devir notu; not bekleniyorken ret; not sonrası boşa düşünce sıfırla", () => {
    expect(resetDecision(member({ durum: "calisiyor" }), clean).tur).toBe("devir");
    expect(resetDecision(member({ durum: "onay" }), clean).tur).toBe("devir");
    expect(resetDecision(member({ isler: [is] }), clean).tur).toBe("devir");
    const requested = { kirli: [], handoverRequested: "2026-10-18T13:05:00.000Z" };
    expect(
      resetDecision(
        member({ durum: "calisiyor", sonEtkinlik: "2026-10-18T13:06:00.000Z" }),
        requested,
      ).tur,
    ).toBe("reddet");
    expect(
      resetDecision(member({ isler: [is], sonEtkinlik: "2026-10-18T13:00:00.000Z" }), requested)
        .tur,
    ).toBe("reddet");
    expect(
      resetDecision(member({ isler: [is], sonEtkinlik: "2026-10-18T13:07:00.000Z" }), requested),
    ).toEqual({ tur: "sifirla" });
  });

  it("açık görevi süren (waiting, task) üye: devir notu istenir; not sonrası turu bitince sıfırlanır", () => {
    const task = {
      kind: "task",
      job: "other",
      detail: "#12",
      task: "open",
      since: "2026-10-18T12:00:00.000Z",
    } as const;
    const waiting = (sonEtkinlik: string) =>
      member({ durum: "waiting", waiting: task, isler: [is], sonEtkinlik });
    expect(resetDecision(waiting("2026-10-18T13:00:00.000Z"), clean)).toEqual({
      tur: "devir",
      neden: "working",
    });
    const requested = {
      kirli: [],
      handoverRequested: "2026-10-18T13:05:00.000Z",
      now: Date.parse("2026-10-18T13:10:00.000Z"),
    };
    // not istendikten sonra etkinlik yok → hâlâ bekleniyor
    expect(resetDecision(waiting("2026-10-18T13:00:00.000Z"), requested).tur).toBe("reddet");
    // not yazıldı, tur bitti (hâlâ waiting/task) → sıfırla
    expect(resetDecision(waiting("2026-10-18T13:07:00.000Z"), requested)).toEqual({
      tur: "sifirla",
    });
    // istekten hemen sonra (iletinin yankısı) devir tamam sayılmaz
    const tooSoon = {
      ...requested,
      now: Date.parse("2026-10-18T13:05:00.000Z") + HANDOVER_MIN_MS - 1,
    };
    expect(resetDecision(waiting("2026-10-18T13:05:01.000Z"), tooSoon).tur).toBe("reddet");
    // soru sormuş (task: question) üye de aynı kurala uyar
    const question = member({
      durum: "waiting",
      waiting: { ...task, task: "question" },
      sonEtkinlik: "2026-10-18T13:07:00.000Z",
    });
    expect(resetDecision(question, requested)).toEqual({ tur: "sifirla" });
    // devir tamam ama commit'lenmemiş değişiklik → ret
    expect(
      resetDecision(waiting("2026-10-18T13:07:00.000Z"), { ...requested, kirli: ["w (1 file)"] })
        .tur,
    ).toBe("reddet");
  });

  it("işi süren (kind ≠ task) üye devir sonrası da reddedilir; çalışan üye de", () => {
    const requested = {
      kirli: [],
      handoverRequested: "2026-10-18T13:05:00.000Z",
      now: Date.parse("2026-10-18T13:10:00.000Z"),
    };
    const after = "2026-10-18T13:07:00.000Z";
    const heavy = { kind: "heavy", job: "test", detail: "vitest", since: after } as const;
    const background = { kind: "background", job: "helper", detail: "", since: after } as const;
    for (const w of [heavy, background]) {
      const k = resetDecision(
        member({ durum: "waiting", waiting: w, sonEtkinlik: after }),
        requested,
      );
      expect(k.tur).toBe("reddet");
      expect(k.tur === "reddet" && k.neden).toMatch(/still running/);
    }
    expect(resetDecision(member({ durum: "calisiyor", sonEtkinlik: after }), requested).tur).toBe(
      "reddet",
    );
    expect(resetDecision(member({ durum: "cevap", sonEtkinlik: after }), requested).tur).toBe(
      "reddet",
    );
  });

  it("commit'lenmemiş değişiklik → ret (devir tamam olsa da)", () => {
    const k = resetDecision(member({}), { kirli: ["x (2 dosya)"], handoverRequested: null });
    expect(k).toEqual({ tur: "reddet", neden: "uncommitted changes: x (2 dosya)" });
  });

  it("devir notu worktree'ye yazdırır, commit ister, yeni iş başlatmaz", () => {
    expect(HANDOVER_MESSAGE).toMatch(/in your own worktree/);
    expect(HANDOVER_MESSAGE).toMatch(/commit everything/);
    expect(HANDOVER_MESSAGE).toMatch(/Do not start new work/);
  });

  it("depo dışı işte devir notunun yeri tanımlı: task progress (görev yoksa koordinatöre mesaj)", () => {
    expect(HANDOVER_MESSAGE).toMatch(/\.memory\\status\.md/);
    expect(HANDOVER_MESSAGE).toMatch(/outside a repository/);
    expect(HANDOVER_MESSAGE).toMatch(/task progress "handover: <note>"/);
    expect(HANDOVER_MESSAGE).toMatch(
      /no open task, put the note in your message to the coordinator/,
    );
  });
});

describe("ekip sifirla uçtan uca (terminal sunucusu + komut)", () => {
  const root = mkdtempSync(join(tmpdir(), "ekip-sifirla-"));
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const git = (cwd: string, ...a: string[]) =>
    execFileSync("git", a, { cwd, windowsHide: true, stdio: "ignore" });

  it("kirli worktree tespiti", () => {
    const wt = join(root, ".calisma", "calisan3", "sistem");
    mkdirSync(wt, { recursive: true });
    git(wt, "init", "-q");
    writeFileSync(join(wt, "a.txt"), "x");
    expect(kirliCalismalar(root, "calisan3")).toEqual([`${wt} (1 file)`]);
    expect(kirliCalismalar(root, "calisan1")).toEqual([]);
  });

  it("boştaki sıfırlanır, çalışana devir notu gider, kirli reddedilir; not sonrası çalışan da sıfırlanır", async () => {
    const env = { DB_PATH: join(root, "veri", "workspace.db"), WORKSPACE_ROOT: root };
    const stateDir = join(root, "veri", "ekip");
    mkdirSync(stateDir, { recursive: true });
    const writeStatus = (members: Member[]) =>
      writeFileSync(
        awarenessPath(stateDir),
        JSON.stringify({
          guncellendi: new Date().toISOString(),
          bagli: true,
          uyeler: members,
          uyarilar: [],
          sonGuncelleme: null,
          sonOlaylar: [],
          kalici: {},
        }),
      );

    const resetIds: string[] = [];
    const sources: string[] = [];
    const sent: [string, string][] = [];
    const terminal = (id: string) => ({
      open: true,
      connect: () => ({ resize() {}, close() {} }),
      restart: (source: string) => (resetIds.push(id), sources.push(source)),
    });
    const fake = {
      snapshot: () => [],
      olcumler: () => [],
      messages: () => [],
      addressList: () => [],
      submit: (id: string, text: string) => (sent.push([id, text]), true),
      yenileHepsi: () => {},
      stopAll: () => {},
      get: (id: string) => terminal(id),
    } as unknown as TeamTerminals;
    const silent = { info() {}, warn() {}, error() {} } as unknown as Logger;
    const server = await openTerminalServer(fake, {
      stateDir,
      log: silent,
      commit: null,
      cleanup: false,
    });
    try {
      writeStatus([
        member({ id: "calisan1" }),
        member({ id: "calisan2", durum: "calisiyor", sonEtkinlik: new Date().toISOString() }),
        member({ id: "calisan3" }),
      ]);
      expect(await reset("calisan1", env)).toBe(0);
      expect(resetIds).toEqual(["calisan1"]);

      expect(await reset("calisan2", env)).toBe(2);
      expect(sent).toEqual([["calisan2", HANDOVER_MESSAGE]]);
      expect(resetIds).toEqual(["calisan1"]); // çalışan sıfırlanmadı
      const requested = JSON.parse(readFileSync(join(stateDir, "sifirla.json"), "utf8")).calisan2;
      expect(typeof requested).toBe("string");

      // kirli worktree (önceki testte açıldı) → ret
      expect(await reset("calisan3", env)).toBe(2);
      expect(resetIds).toEqual(["calisan1"]);

      // ikinci deneme: not daha bekleniyor (hâlâ çalışıyor) → ret, ikinci not gitmez
      expect(await reset("calisan2", env)).toBe(2);
      expect(sent).toHaveLength(1);

      // not yazıldı, üye boşa düştü → sıfırlanır, devir kaydı silinir
      await new Promise((r) => setTimeout(r, 5));
      writeStatus([member({ id: "calisan2", isler: [is], sonEtkinlik: new Date().toISOString() })]);
      const later = () => Date.now() + HANDOVER_MIN_MS;
      expect(await reset("calisan2", env, { now: later })).toBe(0);
      expect(resetIds).toEqual(["calisan1", "calisan2"]);
      expect(JSON.parse(readFileSync(join(stateDir, "sifirla.json"), "utf8"))).toEqual({});

      expect(await reset("yok", env)).toBe(1);
      // komut kendini bildirir: sistem yenilemesi (Ali'ninkinden ayrı)
      expect(sources).toEqual(["ekip_sifirla", "ekip_sifirla"]);

      // arayüzün "yeni konuşma" düğmesi (kaynaksız `yeni`) Ali'nin elle yenilemesidir
      const ws = new WebSocket(`ws://127.0.0.1:${server.bilgi.port}/terminal/calisan5`, {
        headers: { [TOKEN_TITLE]: server.bilgi.anahtar },
      });
      await new Promise((r) => ws.once("open", r));
      ws.send(JSON.stringify({ t: "yeni" }));
      await expect.poll(() => sources.length).toBe(3);
      ws.close();
      expect(resetIds.at(-1)).toBe("calisan5");
      expect(sources.at(-1)).toBe("kullanici");
    } finally {
      await server.kapat();
    }
  }, 60_000);
});
