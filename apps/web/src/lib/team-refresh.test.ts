// "Tümünü yenile" uçtan uca: POST /api/team/refresh → gerçek `ekip sifirla hepsi --json` komutu →
// terminal sunucusu ucu (sahte ws). Boştaki yenilenir, çalışana devir notu gider.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { terminalRoleList } from "@workspace/shared";
import { POST } from "@/app/api/team/refresh/route";
import { texts } from "./strings";
import { refreshSummary } from "./team-refresh";

describe("yenileme özeti", () => {
  it("komutun JSON satırını gruplar; hata ve bozuk çıktı okunur", () => {
    const out =
      "uyarı satırı\n" +
      JSON.stringify({
        sonuclar: [
          { id: "calisan1", sonuc: "sifirlandi" },
          { id: "calisan2", sonuc: "devir", neden: "çalışıyor" },
          { id: "calisan3", sonuc: "atlandi", neden: "terminal kapalı" },
        ],
      });
    expect(refreshSummary(out)).toEqual({
      ok: true,
      yenilenen: ["calisan1"],
      devir: ["calisan2"],
      atlanan: [{ id: "calisan3", neden: "terminal kapalı" }],
    });
    expect(refreshSummary('{"hata":"bağlı değil"}')).toEqual({ ok: false, hata: "bağlı değil" });
    expect(refreshSummary("çöp").ok).toBe(false);
  });

  it("bildirim metni kısa ve Türkçe", () => {
    const t = texts.refreshAll;
    expect(t.sonuc(4, ["Pixel", "Nova"], 1)).toBe(
      "4 terminal yenilendi. Pixel ve Nova için devir notu istendi. 1 terminal atlandı.",
    );
    expect(t.sonuc(0, [], 0)).toBe("Yenilenen terminal olmadı.");
    expect(t.busyWarning(["Pixel", "Byte", "Nova"])).toMatch(
      /^Pixel, Byte ve Nova şu an çalışıyor/,
    );
  });
});

describe("Tümünü yenile uçtan uca (sunucu ucu → ekip sifirla → terminal sunucusu)", () => {
  const root = mkdtempSync(join(tmpdir(), "tumunu-yenile-"));
  const oldEnv = { ...process.env };
  afterAll(() => {
    process.env = oldEnv;
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it("boştakiler yenilenir, çalışana devir notu gider, sonuç sayıyla döner", async () => {
    const stateDir = join(root, "veri", "ekip");
    mkdirSync(stateDir, { recursive: true });
    const now = new Date().toISOString();
    const roles = terminalRoleList().map((r) => r.id);
    const worker = roles[1]!;
    writeFileSync(
      join(stateDir, "farkindalik.json"),
      JSON.stringify({
        guncellendi: now,
        bagli: true,
        uyeler: roles.map((id) => ({
          id,
          label: id,
          durum: id === worker ? "calisiyor" : "bosta",
          sonEtkinlik: now,
          isler: [],
        })),
        uyarilar: [],
        sonGuncelleme: null,
        sonOlaylar: [],
        kalici: {},
      }),
    );
    // Komut bu ortamı devralır; gerçek veri klasörüne asla dokunmaz (.env var olanı ezmez).
    Object.assign(process.env, {
      DB_PATH: join(root, "veri", "workspace.db"),
      WORKSPACE_ROOT: root,
      WORKTREE_DIR: join(root, ".calisma"),
      LOG_DIR: join(root, "log"),
    });

    // Terminal sunucusu yerine yalnız gelen iletileri kaydeden sahte ws sunucusu (aynı bilgi dosyası).
    const reset: string[] = [];
    const sent: string[] = [];
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise((r) => wss.once("listening", r));
    wss.on("connection", (ws, req) => {
      ws.on("message", (raw) => {
        const m = JSON.parse(String(raw)) as { t: string; id?: string; kaynak?: string };
        const role = /^\/terminal\/(.+)$/.exec(req.url ?? "")?.[1];
        if (m.t === "yeni" && role && m.kaynak === "ekip_sifirla") reset.push(role);
        if (m.t === "gonder" && m.id) sent.push(m.id);
      });
    });
    writeFileSync(
      join(stateDir, "terminal-sunucusu.json"),
      JSON.stringify({
        pid: process.pid,
        port: (wss.address() as AddressInfo).port,
        anahtar: "test",
        commit: null,
        baslangic: now,
      }),
    );
    try {
      const res = await POST();
      const j = await res.json();
      expect(res.status).toBe(200);
      expect(j.ok).toBe(true);
      expect(j.devir).toEqual([worker]);
      expect(j.yenilenen.sort()).toEqual(roles.filter((id) => id !== worker).sort());
      await expect.poll(() => reset.length).toBe(roles.length - 1);
      expect(sent).toEqual([worker]);
    } finally {
      await new Promise((r) => wss.close(r));
    }
  }, 90_000);
});
