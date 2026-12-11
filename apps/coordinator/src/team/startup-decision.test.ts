// Açılış kararı ve kötü işaretleri: 2026-11-24 ve 11-29 olaylarının günlük dizileri (veri\logs\
// terminal-sunucusu.log 2499-2514, 2741-2764) birebir yeniden oynatılır. Eski kural bu dizilerde
// 2.1.329–332'yi işaretliyordu; yeni kural işaretlememeli. Gerçekten açılmayan sürüm hâlâ işaretlenir.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  SHUTDOWN_WAITING_MS,
  CONSOLE_CLOSED,
  ShutdownWatcher,
  ENV_INTERVAL_MS,
  QUICK_EXIT_MS,
  RESUME_QUICK_EXIT_MS,
  openingDecision,
} from "./startup-decision";
import { BAD_DURATION_MS, CHAIN_MS, markBad, badVersions } from "./claude-version";

const DLL_INIT = -1073741502; // 0xC0000142
const SA = 60 * 60_000;
const clean = () => ({ ortam: 0, diger: 0 });

describe("acilisKarari", () => {
  const g = {
    exitCode: 1 as number | undefined,
    sureMs: 200,
    resume: false,
    otomatik: true,
    kapanis: false,
    onceki: clean(),
  };
  it("hızlı olmayan ya da 0 kodlu kapanış olağan akış", () => {
    expect(openingDecision({ ...g, sureMs: QUICK_EXIT_MS })).toEqual({ tur: "olagan" });
    expect(openingDecision({ ...g, exitCode: 0 })).toEqual({ tur: "olagan" });
  });
  it("kapanış sürerken hızlı çıkış sayılmaz (ortam kodu da, kod 1 de)", () => {
    expect(openingDecision({ ...g, kapanis: true, exitCode: DLL_INIT })).toEqual({
      tur: "kapanis",
    });
    expect(openingDecision({ ...g, kapanis: true })).toEqual({ tur: "kapanis" });
  });
  it("0xC0000142 aralıklı yeniden denenir, oturum korunur; üçüncüde işaretlenir", () => {
    const o = { ...g, exitCode: DLL_INIT, resume: true };
    expect(openingDecision(o)).toEqual({ tur: "ortam", deneme: 1, delayMs: ENV_INTERVAL_MS });
    expect(openingDecision({ ...o, onceki: { ortam: 1, diger: 0 } })).toEqual({
      tur: "ortam",
      deneme: 2,
      delayMs: 2 * ENV_INTERVAL_MS,
    });
    expect(openingDecision({ ...o, onceki: { ortam: 2, diger: 0 } })).toEqual({
      tur: "isaretle",
      ortam: true,
    });
    // package-lock exe'si işaretlenemez: olağan akışa (kopma sınırı / Enter)
    expect(openingDecision({ ...o, otomatik: false, onceki: { ortam: 2, diger: 0 } })).toEqual({
      tur: "olagan",
    });
  });
  it("kod 1: sürdürülen oturumda yeni oturum, yeni oturumda bir kez daha, sonra işaret", () => {
    expect(openingDecision({ ...g, resume: true })).toEqual({ tur: "oturumsuz" });
    expect(openingDecision(g)).toEqual({ tur: "yinele", deneme: 1 });
    expect(openingDecision({ ...g, onceki: { ortam: 0, diger: 1 } })).toEqual({
      tur: "isaretle",
      ortam: false,
    });
    expect(openingDecision({ ...g, otomatik: false })).toEqual({ tur: "olagan" });
  });
});

describe("acilisKarari: sürdürülen oturum geç düşerse", () => {
  const g = {
    exitCode: 1 as number | undefined,
    sureMs: 50_000,
    resume: true,
    otomatik: false,
    kapanis: false,
    onceki: clean(),
  };
  it("30 sn'yi aşsa da 2 dk içinde kod 1 ile düşen resume yeni oturum açar (2026-12-11 calisan7 döngüsü)", () => {
    expect(openingDecision(g)).toEqual({ tur: "oturumsuz" });
    expect(openingDecision({ ...g, sureMs: RESUME_QUICK_EXIT_MS })).toEqual({ tur: "olagan" });
  });
  it("çıktıda No conversation found varsa süreye bakılmaz", () => {
    expect(openingDecision({ ...g, sureMs: 10 * 60_000, oturumKayip: true })).toEqual({
      tur: "oturumsuz",
    });
  });
  it("yeni oturum (resume yok) geç düşerse olağan akış; 0 kodu ve ortam kodu etkilenmez", () => {
    expect(openingDecision({ ...g, resume: false })).toEqual({ tur: "olagan" });
    expect(openingDecision({ ...g, exitCode: 0 })).toEqual({ tur: "olagan" });
    expect(openingDecision({ ...g, exitCode: DLL_INIT })).toEqual({ tur: "olagan" });
  });
});

describe("KapanisIzleyici", () => {
  it("iki terminal 2 sn içinde 0x40010004 ile kapanırsa 60 sn kapanış penceresi", () => {
    const k = new ShutdownWatcher();
    expect(k.kaydet("calisan2", CONSOLE_CLOSED, 0)).toBe(false);
    expect(k.kalanMs(10)).toBe(0);
    expect(k.kaydet("calisan5", CONSOLE_CLOSED, 15)).toBe(true);
    expect(k.kalanMs(3_000)).toBe(SHUTDOWN_WAITING_MS + 15 - 3_000);
    expect(k.kalanMs(SHUTDOWN_WAITING_MS + 20)).toBe(0);
  });
  it("tek terminal, aynı terminalin tekrarı, başka kod ya da aralıklı kapanış toplu sayılmaz", () => {
    const k = new ShutdownWatcher();
    k.kaydet("calisan1", CONSOLE_CLOSED, 0);
    k.kaydet("calisan1", CONSOLE_CLOSED, 100);
    k.kaydet("calisan2", 1, 200);
    k.kaydet("calisan3", CONSOLE_CLOSED, 5_000);
    expect(k.kalanMs(5_001)).toBe(0);
  });
});

// ---------- olay yeniden oynatma ----------

type Result = { kod: number; sureMs: number } | null; // null: açılış sağlam, süreç yaşıyor
interface Event {
  t: number;
  rol: string;
  tur: "kapandi" | "ac";
  kod?: number;
  sureMs?: number;
  fresh?: boolean;
}

/**
 * Terminal sunucusunun kapanış akışı, sahte saatle. `kural`: "eski" = 2026-11-30 öncesi onExit
 * (terminals.ts), "yeni" = acilisKarari + KapanisIzleyici + süreli işaret. `olum`: sunucunun
 * öldüğü an (Windows kapandı); sonrasında olay işlenmez.
 */
function play(o: {
  kural: "eski" | "yeni";
  /** Rol → ilk kapanış (uzun çalışmadan sonra) anı ve kodu. */
  closings: { rol: string; t: number; kod: number }[];
  /** Açılış sonucu: an, sürüm ve oturum türüne göre. */
  acilis: (t: number, sdk: string, fresh: boolean) => Result;
  versions: string[]; // [aktif, yedek]
  olum?: number;
  bitir?: number;
}) {
  const root = mkdtempSync(join(tmpdir(), "acilis-oynat-"));
  const watcher = new ShutdownWatcher();
  const queue: Event[] = o.closings.map((k) => ({
    t: k.t,
    rol: k.rol,
    tur: "kapandi",
    kod: k.kod,
    sureMs: 10 * SA,
  }));
  const status = new Map<
    string,
    { resume: boolean; sdk: string; hata: { ortam: number; diger: number }; backReturned?: string }
  >();
  for (const k of o.closings)
    status.set(k.rol, { resume: true, sdk: o.versions[0]!, hata: clean() });
  const oldBad = new Set<string>();
  const openings: { t: number; rol: string; sdk: string; fresh: boolean }[] = [];
  const bad = (t: number) => (o.kural === "eski" ? oldBad : badVersions(root, t));
  const pick = (t: number) => o.versions.find((v) => !bad(t).has(v)) ?? "0.3.325";
  const finish = o.bitir ?? 10 * 60_000;
  const open = (t: number, role: string, fresh: boolean) =>
    queue.push({ t, rol: role, tur: "ac", fresh });
  const waitRemaining = (t: number) => t + watcher.kalanMs(t);

  while (queue.length) {
    queue.sort((a, b) => a.t - b.t);
    const e = queue.shift()!;
    if (e.t > finish || (o.olum !== undefined && e.t >= o.olum)) break;
    const r = status.get(e.rol)!;
    if (e.tur === "ac") {
      if (o.kural === "yeni" && watcher.kalanMs(e.t) > 0) {
        queue.push({ ...e, t: waitRemaining(e.t) });
        continue;
      }
      r.sdk = pick(e.t);
      r.resume = !e.fresh;
      openings.push({ t: e.t, rol: e.rol, sdk: r.sdk, fresh: !!e.fresh });
      const s = o.acilis(e.t, r.sdk, !!e.fresh);
      if (s)
        queue.push({
          t: e.t + s.sureMs,
          rol: e.rol,
          tur: "kapandi",
          kod: s.kod,
          sureMs: s.sureMs,
        });
      continue;
    }
    const code = e.kod!;
    const auto = r.sdk !== "0.3.325";
    if (o.kural === "eski") {
      const fast = code !== 0 && e.sureMs! < QUICK_EXIT_MS;
      if (r.resume && fast) {
        open(e.t + 100, e.rol, true);
        continue;
      }
      if (fast && auto) {
        oldBad.add(r.sdk);
        if (pick(e.t) !== r.sdk) {
          open(e.t + 100, e.rol, true);
          continue;
        }
      }
      open(e.t + 3_000, e.rol, false); // kopmaSonrasiAc
      continue;
    }
    watcher.kaydet(e.rol, code, e.t);
    const k = openingDecision({
      exitCode: code,
      sureMs: e.sureMs!,
      resume: r.resume,
      otomatik: auto,
      kapanis: watcher.kalanMs(e.t) > 0,
      onceki: r.hata,
    });
    if (k.tur === "olagan") r.hata = clean();
    if (k.tur === "kapanis") open(waitRemaining(e.t), e.rol, false);
    else if (k.tur === "ortam") {
      r.hata = { ...r.hata, ortam: k.deneme };
      open(Math.max(e.t + k.delayMs, waitRemaining(e.t)), e.rol, false);
    } else if (k.tur === "oturumsuz") open(e.t + 100, e.rol, true);
    else if (k.tur === "yinele") {
      r.hata = { ...r.hata, diger: k.deneme };
      open(e.t + 100, e.rol, true);
    } else if (k.tur === "isaretle") {
      r.hata = clean();
      const s = markBad(root, r.sdk, `${e.rol} açılışında çıkış kodu ${code}`, {
        kod: code,
        now: e.t,
        ...(r.backReturned ? { backReturned: r.backReturned } : {}),
      });
      delete r.backReturned;
      if (s.durum === "isaretlendi" && pick(e.t) !== r.sdk) {
        r.backReturned = r.sdk;
        open(e.t + 100, e.rol, !k.ortam);
      }
    } else if (code !== 0) open(Math.max(e.t + 3_000, waitRemaining(e.t)), e.rol, false);
  }
  return { kok: root, kotu: [...bad(finish)].sort(), acilislar: openings };
}

// Gerçek zaman çizelgesi (ms, ilk 0x40010004'e göre). Kapanan oturumda açılan her süreç 0xC0000142
// ile hemen düşer (günlükte kapanış ile açılış aynı milisaniyede).
const closing =
  (olum: number) =>
  (t: number): Result =>
    t < olum ? { kod: DLL_INIT, sureMs: 1 } : null;

describe("2026-11-24 olayı (calisan2+5, 0.3.330 etkin, 0.3.329 yedek)", () => {
  const closings = [
    { rol: "calisan2", t: 0, kod: CONSOLE_CLOSED }, // 01:40:41.987
    { rol: "calisan5", t: 15, kod: CONSOLE_CLOSED }, // 01:40:42.002
  ];
  const olum = 5_170; // kotu-0.3.329.json 01:40:47.157 son yazılan dosya
  const versions = ["0.3.330", "0.3.329"];

  it("eski kural iki sürümü de işaretler (günlükteki sonuç)", () => {
    const r = play({
      kural: "eski",
      closings: closings,
      acilis: closing(olum),
      versions: versions,
      olum,
    });
    expect(r.kotu).toEqual(["0.3.329", "0.3.330"]);
  });

  it("yeni kural: kapanış penceresinde yeniden açmaz, hiçbir sürümü işaretlemez", () => {
    const r = play({
      kural: "yeni",
      closings: closings,
      acilis: closing(olum),
      versions: versions,
      olum,
    });
    expect(r.kotu).toEqual([]);
    expect(r.acilislar).toEqual([]);
  });

  it("makine kapanmadıysa (kapanış iptal): 60 sn sonra aynı oturumla, etkin sürümde açılır", () => {
    const r = play({ kural: "yeni", closings: closings, acilis: () => null, versions: versions });
    expect(r.kotu).toEqual([]);
    expect(r.acilislar.map((a) => [a.rol, a.sdk, a.fresh]).sort()).toEqual([
      ["calisan2", "0.3.330", false],
      ["calisan5", "0.3.330", false],
    ]);
    expect(Math.min(...r.acilislar.map((a) => a.t))).toBeGreaterThanOrEqual(SHUTDOWN_WAITING_MS);
  });
});

describe("2026-11-29 olayı (calisan4+5+6, 0.3.332 etkin, 0.3.331 yedek)", () => {
  const closings = [
    { rol: "calisan6", t: 0, kod: CONSOLE_CLOSED }, // 01:15:59.614
    { rol: "calisan5", t: 15, kod: CONSOLE_CLOSED }, // .629
    { rol: "calisan4", t: 47, kod: CONSOLE_CLOSED }, // .661
  ];
  const olum = 5_950; // kotu-0.3.331.json 01:16:05.554
  const versions = ["0.3.332", "0.3.331"];

  it("eski kural iki sürümü de işaretler", () => {
    const r = play({
      kural: "eski",
      closings: closings,
      acilis: closing(olum),
      versions: versions,
      olum,
    });
    expect(r.kotu).toEqual(["0.3.331", "0.3.332"]);
  });

  it("yeni kural işaretlemez", () => {
    const r = play({
      kural: "yeni",
      closings: closings,
      acilis: closing(olum),
      versions: versions,
      olum,
    });
    expect(r.kotu).toEqual([]);
  });

  it("kapanış 60 sn'den uzun sürse bile (makine 90 sn yaşadı) ortam kodu işaret değil", () => {
    const r = play({
      kural: "yeni",
      closings: closings,
      acilis: closing(90_000),
      versions: versions,
      olum: 90_000,
    });
    expect(r.kotu).toEqual([]);
  });
});

describe("tek terminal, kapanış algılanmadan 0xC0000142 (toplu değil)", () => {
  it("aralıklı denenir; geçici sorunsa işaretlenmez", () => {
    const r = play({
      kural: "yeni",
      closings: [{ rol: "calisan1", t: 0, kod: CONSOLE_CLOSED }],
      acilis: (t) => (t < 20_000 ? { kod: DLL_INIT, sureMs: 1 } : null),
      versions: ["0.3.332", "0.3.331"],
    });
    expect(r.kotu).toEqual([]);
    expect(r.acilislar.at(-1)).toMatchObject({ sdk: "0.3.332", fresh: false });
  });
});

describe("gerçekten açılmayan sürüm hâlâ işaretlenip geri alınır", () => {
  it("kod 1 ile tekrarlı hızlı çıkış (kapanış dışı): işaretlenir, yedekle açılır", () => {
    const r = play({
      kural: "yeni",
      closings: [{ rol: "calisan3", t: 0, kod: 1 }],
      acilis: (_t, sdk) => (sdk === "0.3.400" ? { kod: 1, sureMs: 200 } : null),
      versions: ["0.3.400", "0.3.399"],
    });
    expect(r.kotu).toEqual(["0.3.400"]);
    expect(r.acilislar.at(-1)).toMatchObject({ sdk: "0.3.399" });
  });

  it("0xC0000142 kapanış dışında üç kez (30 sn, 60 sn arayla): işaretlenir", () => {
    const r = play({
      kural: "yeni",
      closings: [{ rol: "calisan3", t: 0, kod: DLL_INIT }],
      acilis: (_t, sdk) => (sdk === "0.3.400" ? { kod: DLL_INIT, sureMs: 50 } : null),
      versions: ["0.3.400", "0.3.399"],
    });
    expect(r.kotu).toEqual(["0.3.400"]);
    const backup = r.acilislar.find((a) => a.sdk === "0.3.399")!;
    expect(backup.t).toBeGreaterThanOrEqual(3 * ENV_INTERVAL_MS);
    expect(backup.fresh).toBe(false); // ortam hatasında oturum korunur
  });

  it("etkin ve yedek ikisi de düşerse zincir durur: ortak neden, ikisi de işaretsiz", () => {
    const r = play({
      kural: "yeni",
      closings: [{ rol: "calisan3", t: 0, kod: 1 }],
      acilis: (_t, sdk) => (sdk === "0.3.325" ? null : { kod: 1, sureMs: 200 }),
      versions: ["0.3.400", "0.3.399"],
    });
    expect(r.kotu).toEqual([]);
    expect(r.acilislar.map((a) => a.sdk)).not.toContain("0.3.325");
  });
});

describe("kötü işaretleri", () => {
  const root = () => mkdtempSync(join(tmpdir(), "kotu-isaret-"));
  const T = Date.parse("2026-12-01T00:00:00Z");

  it("7 gün sürer; yeniden işaretlenirse süre ikiye katlanır", () => {
    const k = root();
    expect(markBad(k, "0.3.400", "x", { now: T })).toEqual({
      durum: "isaretlendi",
      bitis: T + BAD_DURATION_MS,
    });
    expect(badVersions(k, T + BAD_DURATION_MS - 1).has("0.3.400")).toBe(true);
    expect(badVersions(k, T + BAD_DURATION_MS).has("0.3.400")).toBe(false);
    const t2 = T + BAD_DURATION_MS + 1;
    expect(markBad(k, "0.3.400", "x", { now: t2 })).toMatchObject({
      bitis: t2 + 2 * BAD_DURATION_MS,
    });
  });

  it("aynı olayda başka terminal aynı sürümü yazarsa süre katlanmaz", () => {
    const k = root();
    markBad(k, "0.3.400", "calisan1", { now: T });
    expect(markBad(k, "0.3.400", "calisan2", { now: T + 1_000 })).toMatchObject({
      bitis: T + 1_000 + BAD_DURATION_MS,
    });
  });

  it("zincir: döndüğü sürüm ZINCIR_MS içinde düşerse ikisi de işaretsiz, ilk dosya iz için kalır", () => {
    const k = root();
    markBad(k, "0.3.400", "a", { now: T });
    const s = { now: T + CHAIN_MS - 1, backReturned: "0.3.400" };
    expect(markBad(k, "0.3.399", "b", s)).toEqual({
      durum: "zincir",
      diger: "0.3.400",
    });
    expect(badVersions(k, T + CHAIN_MS)).toEqual(new Set());
    expect(JSON.parse(readFileSync(join(k, "kotu-0.3.400.json"), "utf8")).gecersiz).toContain(
      "0.3.399",
    );
    expect(existsSync(join(k, "kotu-0.3.399.json"))).toBe(false);
  });

  it("zincir değil: başka terminalde dönülen sürüm, --version denemesi, süresi geçmiş olay", () => {
    const k = root();
    markBad(k, "0.3.400", "a", { now: T });
    // bu terminal 400'den dönmedi (yedek başka terminalde sağlam açılmıştı)
    expect(markBad(k, "0.3.399", "b", { now: T + 1 })).toMatchObject({ durum: "isaretlendi" });
    markBad(k, "0.3.500", "deneme", { tur: "deneme", now: T });
    const d = { now: T + 2, backReturned: "0.3.500" };
    expect(markBad(k, "0.3.398", "c", d)).toMatchObject({ durum: "isaretlendi" });
    const g = { now: T + CHAIN_MS + 1, backReturned: "0.3.400" };
    expect(markBad(k, "0.3.397", "d", g)).toMatchObject({ durum: "isaretlendi" });
  });

  it("geçiş: eski kodun 0xC0000142 işaretleri (canlıdaki 0.3.329–332) geçersiz; başka eski işaret 7 gün", () => {
    const k = root();
    // canlı veri\claude-surumleri\kotu-*.json dosyalarının birebir içeriği
    const old = {
      "0.3.329": {
        zaman: "2026-11-24T01:40:47.157Z",
        neden: "calisan2 açılışında çıkış kodu -1073741502",
      },
      "0.3.330": {
        zaman: "2026-11-24T01:40:46.496Z",
        neden: "calisan5 açılışında çıkış kodu -1073741502",
      },
      "0.3.331": {
        zaman: "2026-11-29T01:16:05.554Z",
        neden: "calisan6 açılışında çıkış kodu -1073741502",
      },
      "0.3.332": {
        zaman: "2026-11-29T01:16:04.858Z",
        neden: "calisan5 açılışında çıkış kodu -1073741502",
      },
      "0.3.300": { zaman: "2026-11-29T00:00:00.000Z", neden: "calisan1 açılışında çıkış kodu 1" },
    };
    for (const [sdk, v] of Object.entries(old))
      writeFileSync(join(k, `kotu-${sdk}.json`), JSON.stringify(v));
    const now = Date.parse("2026-11-30T12:00:00Z");
    expect(badVersions(k, now)).toEqual(new Set(["0.3.300"]));
    expect(badVersions(k, Date.parse("2026-12-06T00:00:01Z"))).toEqual(new Set());
  });
});
