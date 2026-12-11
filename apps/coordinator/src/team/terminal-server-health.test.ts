// Terminal sunucusu sağlığı (2026-12-04): eski kodlu sunucu ekip boşken oturumlar sürdürülerek yenilenir;
// açılamayan terminal, uzun kapalı terminal ve ulaşılamayan sunucu koordinatöre bir kez bildirilir.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { terminalRoleList } from "@workspace/shared";
import type { Logger } from "../logger";
import { isTerminalServerOld, type GitReader } from "../live-update";
import { RemoteTeam } from "./remote-team";
import { infoFile, type MemberStatus, type ServerMessage } from "./terminal-server";
import {
  CLOSED_ALERT_MS,
  DOWN_ALERT_MS,
  IDLE_MS,
  RESTART_INTERVAL_MS,
  TerminalServerHealth,
  type HealthTeam,
} from "./terminal-server-health";

const silent = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger;
const idle = (id: string, extra: Partial<MemberStatus> = {}): MemberStatus => ({
  id,
  open: true,
  lastOutputAt: 0,
  busy: false,
  ...extra,
});

function fakeTeam(members: MemberStatus[], stale = true) {
  const state = { bagli: true, stale, members, restarts: 0, kopuk: 0 };
  const team: HealthTeam = {
    get bagli() {
      return state.bagli;
    },
    snapshot: () => state.members,
    sunucuEskiMi: () => state.bagli && state.stale,
    sunucuyuYenile: () => (state.restarts++, true),
    kopukMs: () => (state.bagli ? 0 : state.kopuk),
  };
  return { state, team };
}

function health(team: HealthTeam, clock: { now: number }, busy?: () => string | null) {
  const notes: string[] = [];
  const h = new TerminalServerHealth({
    team,
    log: silent,
    notify: (t) => notes.push(t),
    now: () => clock.now,
    ...(busy ? { busy } : {}),
  });
  return { h, notes };
}

describe("eski kodlu terminal sunucusu", () => {
  it("ekip boşken yenilenir; çalışan, bekleyen ya da az önce çıktı veren üye varsa ertelenir", () => {
    const clock = { now: 10 * IDLE_MS };
    const { state, team } = fakeTeam([idle("calisan1"), idle("calisan2", { busy: true })]);
    const { h } = health(team, clock);
    expect(h.tick()).toBe("ertelendi");
    state.members = [idle("calisan1"), idle("calisan2", { action: { kind: "onay", time: "" } })];
    expect(h.tick()).toBe("ertelendi");
    state.members = [idle("calisan1"), idle("calisan2", { lastOutputAt: clock.now - 1000 })];
    expect(h.tick()).toBe("ertelendi");
    expect(state.restarts).toBe(0);
    state.members = [idle("calisan1"), idle("calisan2", { lastOutputAt: clock.now - IDLE_MS })];
    expect(h.tick()).toBe("yenilendi");
    expect(state.restarts).toBe(1);
    // Yeni sunucu da eski görünürse (ör. bozuk açılış) art arda yenilemez.
    clock.now += 60_000;
    expect(h.tick()).toBe("ertelendi");
    clock.now += RESTART_INTERVAL_MS;
    expect(h.tick()).toBe("yenilendi");
  });

  it("ekip dışı meşguliyet (onaylı birleştirme) yenilemeyi erteler; güncel sunucu yenilenmez", () => {
    const clock = { now: 10 * IDLE_MS };
    const { state, team } = fakeTeam([idle("calisan1")]);
    let merging: string | null = "merge";
    const { h } = health(team, clock, () => merging);
    expect(h.tick()).toBe("ertelendi");
    state.stale = false;
    merging = null;
    expect(h.tick()).toBe("guncel");
    expect(state.restarts).toBe(0);
  });
});

describe("sağlık uyarısı", () => {
  it("açılış hatası bir kez bildirilir; hata sürdükçe tekrarlanmaz, yeni arızada yeniden", () => {
    const clock = { now: 10 * IDLE_MS };
    const error = {
      zaman: "2026-12-04T15:13:00.000Z",
      mesaj: "ENOENT: ...\\prompts\\ekip\\ortak.md",
    };
    const { state, team } = fakeTeam(
      [idle("calisan3", { open: false, acilisHatasi: error })],
      false,
    );
    const { h, notes } = health(team, clock);
    h.tick();
    clock.now += CLOSED_ALERT_MS + 1000;
    h.tick();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("calisan3");
    expect(notes[0]).toContain("ortak.md");
    // Açıldı, sonra yeniden arızalandı.
    state.members = [idle("calisan3")];
    h.tick();
    state.members = [
      idle("calisan3", {
        open: false,
        acilisHatasi: { ...error, zaman: "2026-12-04T16:00:00.000Z" },
      }),
    ];
    h.tick();
    expect(notes).toHaveLength(2);
  });

  it("hatayı bildirmeyen eski sunucuda da uzun kapalı terminal bildirilir (eski kod notuyla)", () => {
    const clock = { now: 10 * IDLE_MS };
    const { team } = fakeTeam([idle("calisan1"), idle("calisan4", { open: false })]);
    const { h, notes } = health(team, clock, () => "busy");
    h.tick();
    clock.now += CLOSED_ALERT_MS - 1000;
    h.tick();
    expect(notes).toHaveLength(0);
    clock.now += 2000;
    h.tick();
    clock.now += CLOSED_ALERT_MS;
    h.tick();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("calisan4");
    expect(notes[0]).toContain("old code");
  });

  it("sunucuya uzun süre bağlanılamazsa bir kez bildirilir", () => {
    const clock = { now: 10 * IDLE_MS };
    const { state, team } = fakeTeam([], false);
    const { h, notes } = health(team, clock);
    state.bagli = false;
    state.kopuk = DOWN_ALERT_MS - 1;
    expect(h.tick()).toBe("kopuk");
    state.kopuk = DOWN_ALERT_MS;
    h.tick();
    h.tick();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("not been reachable");
  });
});

// Uçtan uca (sahte sunucu): klasör taşınmadan önceki depodan çalışan sunucu eski sayılır; ekip boşken
// `kapat` alır ve yenisi beklemeden, kayıtlı oturumlar sürdürülerek (`yeni: false`) başlatılır.
describe("eski depo klasöründen çalışan sunucu", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ts-saglik-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("ekip boşken kapatılıp yeni kodla, oturumlar sürdürülerek açılır", async () => {
    const stateDir = join(tmp, "ekip");
    mkdirSync(stateDir, { recursive: true });
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    const port = await new Promise<number>((r) =>
      server.once("listening", () => r((server.address() as { port: number }).port)),
    );
    const status: ServerMessage = {
      t: "durum",
      commit: "h1",
      pid: process.pid,
      members: terminalRoleList().map((r) => ({
        id: r.id,
        open: true,
        lastOutputAt: 0,
        busy: false,
      })),
      messages: [],
      adresler: [],
    };
    const received: string[] = [];
    server.on("connection", (ws) => {
      ws.send(JSON.stringify(status));
      ws.on("message", (d) => {
        received.push(String(d));
        if (JSON.parse(String(d)).t !== "kapat") return;
        // Sunucu terminalleri kapatıp çıkar: bilgi dosyası yaşamayan sürece döner.
        writeFileSync(
          infoFile(stateDir),
          JSON.stringify({ pid: 0x7ffffff0, port, anahtar: "k", commit: "h1", baslangic: "" }),
        );
        for (const c of server.clients) c.terminate();
      });
    });
    const oldRepo = join(tmp, "sistem");
    const newRepo = join(tmp, "system");
    writeFileSync(
      infoFile(stateDir),
      JSON.stringify({
        pid: process.pid,
        port,
        anahtar: "k",
        commit: "h1",
        baslangic: "",
        depo: oldRepo,
      }),
    );
    // Commit aynı: kod farkı yok, yalnız depo klasörü taşındı.
    const git: GitReader = {
      head: () => "h1",
      dal: () => "main",
      clean: () => true,
      changed: () => [],
    };
    const starts: { yeni: boolean }[] = [];
    const team = new RemoteTeam({
      stateDir,
      workspaceRoot: tmp,
      log: silent,
      startServer: (o) => starts.push(o),
      isServerOld: (commit, depo) => isTerminalServerOld(commit, git, depo, newRepo),
    });
    team.start();
    try {
      const until = Date.now() + 10_000;
      while (!team.bagli && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
      expect(team.bagli).toBe(true);
      expect(team.sunucuEskiMi()).toBe(true);
      const h = new TerminalServerHealth({ team, log: silent, notify: () => {} });
      expect(h.tick()).toBe("yenilendi");
      const end = Date.now() + 10_000;
      while (!starts.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
      expect(received.map((m) => JSON.parse(m).t)).toContain("kapat");
      expect(starts).toEqual([{ yeni: false }]);
    } finally {
      team.stop();
      server.close();
    }
  }, 30_000);
});
