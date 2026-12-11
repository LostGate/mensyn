// Canlı güncelleme sağlık kontrolü (scripts/team-check.mts) uçtan uca: sahte web + terminal
// sunucusuna karşı gerçek betik çalışır. Güncellemeden önce zaten kapalı olan terminal hata sayılmamalı,
// güncellemenin kapattığı terminal yakalanmalı (2026-10-19: Luna/Bolt saatlerdir kapalıydı, güncelleme
// bu yüzden geri alındı).
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { terminalRoleList } from "@workspace/shared";

const root = resolve(import.meta.dirname, "../../..");
const script = join(root, "scripts", "team-check.mts");
const tsx = join(root, "node_modules", "tsx", "dist", "cli.mjs");
const run = promisify(execFile);

let close: (() => void)[] = [];
afterEach(() => {
  for (const k of close) k();
  close = [];
});

function listen(s: Server | WebSocketServer, port: number): Promise<boolean> {
  return new Promise((ok) => {
    s.once("error", () => ok(false));
    s.once("listening", () => ok(true));
    if (s instanceof WebSocketServer) return;
    s.listen(port, "127.0.0.1");
  });
}

/** Terminal durum çerçevesinin biçimi: yeni sunucu ikisini, eski sunucu yalnız `acik` yollar (alan 12). */
type FrameStyle = "both" | "new" | "old";
const statusFrame = (open: boolean, style: FrameStyle) =>
  style === "new"
    ? { t: "durum", open }
    : style === "old"
      ? { t: "durum", acik: open }
      : { t: "durum", open, acik: open };

/**
 * Web portu ve bir üstünde terminal portu; `isOpen`: terminal kimliği → bağlanınca bildirdiği durum.
 * `silentUntil` anından önce terminal bağlantıları çerçevesiz kapanır (terminal sunucusu yeniden başlıyor).
 */
async function fakeServer(
  isOpen: () => Record<string, boolean>,
  opts: { style?: FrameStyle; silentUntil?: number; count?: number } = {},
): Promise<number> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const port = 30000 + Math.floor(Math.random() * 20000);
    const web = createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      // `count`: /api/setup-view'in bildirdiği çalışan sayısı (Ayarlar); yoksa eski biçim (alan yok).
      res.end(
        JSON.stringify({
          items: [],
          team: {},
          ...(opts.count ? { ekip: { calisanSayisi: opts.count } } : {}),
        }),
      );
    });
    if (!(await listen(web, port))) continue;
    const wss = new WebSocketServer({ port: port + 1, host: "127.0.0.1" });
    if (!(await listen(wss, port + 1))) {
      web.close();
      continue;
    }
    wss.on("connection", (ws, req) => {
      const path = req.url ?? "";
      if (path.startsWith("/terminal/")) {
        if (Date.now() < (opts.silentUntil ?? 0)) return ws.terminate();
        ws.send(
          JSON.stringify(statusFrame(isOpen()[path.slice(10)] ?? true, opts.style ?? "both")),
        );
      } else if (path === "/sohbet") ws.send(JSON.stringify({ t: "gecmis" }));
      else if (path === "/ses") ws.send(JSON.stringify({ t: "hazir" }));
    });
    close.push(() => {
      for (const c of wss.clients) c.terminate();
      wss.close();
      web.close();
    });
    return port;
  }
  throw new Error("boş port bulunamadı");
}

async function check(...args: string[]): Promise<{ kod: number; cikti: string }> {
  try {
    const r = await run(process.execPath, [tsx, script, ...args], { cwd: root, windowsHide: true });
    return { kod: 0, cikti: r.stdout + r.stderr };
  } catch (e) {
    const h = e as { code: number; stdout: string; stderr: string };
    return { kod: h.code, cikti: h.stdout + h.stderr };
  }
}

describe("ekip kontrolü: güncelleme öncesi kapalı terminal", () => {
  const [closedRole, otherRole] = terminalRoleList().map((r) => r.id);

  it("önceden kapalı terminal sonra da kapalıysa geçer, güncellemenin kapattığı terminalde geri alır", async () => {
    let status: Record<string, boolean> = { [closedRole!]: false };
    const port = await fakeServer(() => status);
    const snapshot = join(mkdtempSync(join(tmpdir(), "ekip-kontrol-")), "team-before.json");

    const before = await check(String(port), "--anlik", snapshot);
    expect(before.kod).toBe(0);
    expect(JSON.parse(readFileSync(snapshot, "utf8"))).toMatchObject({
      [closedRole!]: false,
      [otherRole!]: true,
    });

    const passed = await check(String(port), "5", "--onceki", snapshot);
    expect(passed.cikti).toContain("Ekip kontrolü geçti");
    expect(passed.cikti).toContain(`güncellemeden önce kapalıydı: ${closedRole}`);
    expect(passed.kod).toBe(0);

    // Güncelleme sırasında başka bir terminal kapandı: yakalanmalı.
    status = { [closedRole!]: false, [otherRole!]: false };
    const remained = await check(String(port), "1", "--onceki", snapshot);
    expect(remained.kod).toBe(1);
    expect(remained.cikti).toContain(`/terminal/${otherRole}`);
    expect(remained.cikti).not.toContain(`/terminal/${closedRole}:`);
  });

  // 2026-12-05: yeni sunucu yalnız `open` yolladı, betik `acik` bekledi → 6 terminal zaman aşımı, geri alma.
  it.each(["new", "old"] as const)(
    "terminal durumu %s adlı çerçeveyle de okunur",
    async (style) => {
      const port = await fakeServer(() => ({ [closedRole!]: false }), { style });
      const snapshot = join(mkdtempSync(join(tmpdir(), "ekip-kontrol-")), "team-before.json");
      const before = await check(String(port), "--anlik", snapshot);
      expect(before.cikti).toContain(`kapalı terminaller: ${closedRole}`);
      expect(JSON.parse(readFileSync(snapshot, "utf8"))).toMatchObject({
        [closedRole!]: false,
        [otherRole!]: true,
      });
      const passed = await check(String(port), "5", "--onceki", snapshot);
      expect(passed.cikti).toContain("Ekip kontrolü geçti");
      expect(passed.kod).toBe(0);
    },
  );

  // 2026-12-05 08:53: eski koordinatör terminal sunucusunu anlık sırasında yeniden başlattı; yanıt
  // vermeyen terminaller "kapalı" yazıldı. Anlık yanıt gelene dek yeniden sorar.
  it("anlık, yeniden başlayan terminal sunucusunu bekler; yanıt vermeyeni kapalı saymaz", async () => {
    const port = await fakeServer(() => ({}), { silentUntil: Date.now() + 4000 });
    const snapshot = join(mkdtempSync(join(tmpdir(), "ekip-kontrol-")), "team-before.json");
    const r = await check(String(port), "--anlik", snapshot);
    expect(r.cikti).toContain("kapalı terminaller: yok");
    expect(r.cikti).not.toContain("yanıt vermeyen");
    expect(Object.values(JSON.parse(readFileSync(snapshot, "utf8")))).toEqual(
      terminalRoleList().map(() => true),
    );
  }, 30_000);

  it("anlık süresi dolunca yanıt vermeyeni ayrı yazar", async () => {
    const port = await fakeServer(() => ({}), { silentUntil: Date.now() + 60_000 });
    const snapshot = join(mkdtempSync(join(tmpdir(), "ekip-kontrol-")), "team-before.json");
    const r = await check(String(port), "--anlik", snapshot, "--bekle", "1");
    expect(r.cikti).toContain("kapalı terminaller: yok · yanıt vermeyen: ");
    expect(Object.values(JSON.parse(readFileSync(snapshot, "utf8")))).toEqual(
      terminalRoleList().map(() => null),
    );
  }, 30_000);

  // 2026-12-05: çalışan sayısı Ayarlar'dan değişir; kontrol canlı arayüzün bildirdiği sayıyı denetler.
  it("ayardaki çalışan sayısı kadar terminal denetlenir (8 ve 3)", async () => {
    const eight = await check(String(await fakeServer(() => ({}), { count: 8 })), "5");
    expect(eight.cikti).toContain("Ekip kontrolü geçti: 8 terminal");
    // 8. terminal kapalıysa yakalanır (altıdan sonrası da denetleniyor).
    const closed8 = await check(
      String(await fakeServer(() => ({ calisan8: false }), { count: 8 })),
      "1",
    );
    expect(closed8.kod).toBe(1);
    expect(closed8.cikti).toContain("/terminal/calisan8");
    // Sayı 3'e indiyse ekipten çıkan terminalin kapalı olması hata değildir.
    const three = await check(
      String(
        await fakeServer(() => ({ calisan4: false, calisan5: false, calisan6: false }), {
          count: 3,
        }),
      ),
      "5",
    );
    expect(three.cikti).toContain("Ekip kontrolü geçti: 3 terminal");
    expect(three.kod).toBe(0);
  }, 30_000);

  // Sürümler arası: eski sürümün kontrolü hep altı terminal sorar. Yeni terminal sunucusu ekipte
  // olmayan geçerli kimliğe "kapalı" durumu verir; güncelleme öncesi anlıkta kapalı görünen terminal
  // sonra da kapalıysa hata sayılmaz (ekip kontrolü geri almaya düşmez).
  it("eski biçimli arayüzde (sayı alanı yok) varsayılan altı terminal denetlenir", async () => {
    const status = { calisan4: false, calisan5: false, calisan6: false };
    const port = await fakeServer(() => status);
    const snapshot = join(mkdtempSync(join(tmpdir(), "ekip-kontrol-")), "team-before.json");
    await check(String(port), "--anlik", snapshot);
    const r = await check(String(port), "5", "--onceki", snapshot);
    expect(r.cikti).toContain("Ekip kontrolü geçti: 6 terminal");
    expect(r.kod).toBe(0);
  }, 30_000);

  it("anlık yoksa kapalı terminal hata sayılır", async () => {
    const port = await fakeServer(() => ({ [closedRole!]: false }));
    const r = await check(String(port), "1");
    expect(r.kod).toBe(1);
    expect(r.cikti).toContain(`/terminal/${closedRole}`);
  });

  it("güncelleme betikleri durdurmadan önce anlık alır ve kontrole verir", () => {
    for (const name of ["live-update.ps1", "update.ps1"]) {
      const s = readFileSync(join(root, "scripts", name), "utf8");
      const snapshot = s.indexOf("--anlik $teamPrevious");
      const stop = s.search(/stop\.ps1" "durdur\.ps1"\) -TerminallerKalsin|^\s+Stop-Services\s*$/m);
      expect(snapshot, name).toBeGreaterThan(0);
      expect(snapshot, name).toBeLessThan(stop);
      expect(s, name).toMatch(
        /team-check\.mts" "ekip-kontrol\.mts"\) \$\w+ 180 --onceki \$teamPrevious/,
      );
    }
  });
});
