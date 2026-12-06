// #128 düzeltmesi (2026-12-03): kart katmanı tetikleyicisine bağlı açılır, dört yolla kapanır, aynı
// anda tek katman; bağlam katmanı Claude Code /context düzenini birebir çizer. Gerçek fareyle deneme
// Electron'da yapıldı; burada konum hesabı, ızgara ve çizilen düzen sabitlenir.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseContextOutput } from "../../../../coordinator/src/team/context-output";
import {
  ContextOutput,
  ContextView,
  type ContextDumpFull,
  formatShort,
  panelPercent,
  panelToken,
} from "./context-view";
import { layerLocation } from "./card-layer";

describe("katman konumu", () => {
  const screen = { w: 1366, h: 768 };
  it("altta yer varsa tetikleyicinin altına, sol kenarına hizalı açılır", () => {
    const k = layerLocation({ left: 100, top: 200, bottom: 230, width: 300 }, screen, 360, 200);
    expect(k).toMatchObject({ left: 100, top: 236, maxHeight: 768 - 230 - 6 - 8 });
    expect(k.bottom).toBeUndefined();
  });
  it("altta yer yoksa üstüne açılır; sağ kenardan taşmaz", () => {
    const k = layerLocation({ left: 1200, top: 700, bottom: 724, width: 60 }, screen, 540, 600);
    expect(k.top).toBeUndefined();
    expect(k.bottom).toBe(768 - 700 + 6);
    expect(k.left).toBe(1366 - 540 - 8);
    expect(k.maxHeight).toBe(700 - 6 - 8);
    expect(k.origin).toMatch(/100%$/);
  });
  it("dar ekranda genişlik ekrana sığar", () => {
    const k = layerLocation(
      { left: 10, top: 10, bottom: 40, width: 50 },
      { w: 400, h: 800 },
      540,
      0,
    );
    expect(k.left).toBe(8);
  });
});

describe("katman kodu: dört kapanış yolu, tek katman, kilit yok", () => {
  const layer = readFileSync(resolve(__dirname, "card-layer.tsx"), "utf8");
  const view = readFileSync(resolve(__dirname, "team-view.tsx"), "utf8");
  it("dışarı tıklama ve Esc belge düzeyinde; kapat düğmesi var; portal ve sabit konum", () => {
    expect(layer).toMatch(/addEventListener\("pointerdown", onDown, true\)/);
    expect(layer).toMatch(/addEventListener\("keydown", onKey, true\)/);
    expect(layer).toMatch(/data-katman-kapat/);
    expect(layer).toMatch(/createPortal\(/);
    expect(layer).toMatch(/\bfixed\b/);
    // Sayfayı kilitlemez: perde yok, kaydırma kilidi yok.
    expect(layer).not.toMatch(/overflow(:|\s*=)\s*["']?hidden["']?;|kart-perde|inset-0/);
  });
  it("durum TeamView'da: aynı anda tek katman; tetikleyici aç/kapa yapar", () => {
    expect(view).toMatch(/useState<\{ id: string; kind: LayerType \} \| null>/);
    expect(view).toMatch(/layer=\{layer\?\.id === r\.id \? layer\.kind : null\}/);
    expect(view).toMatch(/openLayer === type \? null : type/);
  });
});

describe("bağlam katmanı (Claude'un Context paneli düzeni)", () => {
  const example = readFileSync(
    resolve(__dirname, "../../../../coordinator/src/team/context-output.sample.txt"),
    "utf8",
  );
  const parsed = parseContextOutput(example)!;
  const c = { ...parsed, zaman: "2026-12-03T01:38:00.000Z" } as ContextDumpFull;
  const render = (x: ContextDumpFull) =>
    renderToStaticMarkup(createElement(ContextOutput, { c: x }));
  // Bu bölüm İngilizce beklentiler kullanır (Claude Code adlarıyla aynı); Türkçesi ayrı testte.
  const lang = globalThis as { __wsDil?: string };
  let before: string | undefined;
  beforeAll(() => {
    before = lang.__wsDil;
    lang.__wsDil = "en";
  });
  afterAll(() => {
    lang.__wsDil = before;
  });
  const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/&lt;/g, "<");

  it("üstte yüzde ve toplam/pencere, altında kategori dilimli çubuk; ızgara yok", () => {
    const html = render(c);
    expect(text(html)).toContain("14% used");
    expect(text(html)).toContain("54.9K / 400K");
    expect(html).not.toContain("data-hucre");
    // Dilimler yalnız kullanılan kategoriler, büyükten küçüğe.
    expect([...html.matchAll(/data-dilim="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "System tools",
      "MCP tools",
      "Skills",
      "Messages",
      "MCP server instructions",
      "System prompt",
      "Memory files",
    ]);
  });

  it("satırlar: ad, token, yüzde; pay ve boş alan ayrı grupta; otomatik özetleme satırı", () => {
    const t = text(render(c));
    const order = [
      "54.9K / 400K",
      "Auto-compact at",
      "Auto",
      "System tools|",
      "20K",
      "5%",
      "Memory files|",
      "33",
      "<0.1%",
      "Autocompact buffer",
      "33K",
      "8%",
      "Free space",
      "312.1K",
      "78%",
      "MCP tools",
      "10",
      "Memory files",
      "1",
      "Skills",
      "15",
    ];
    let place = -1;
    for (const s of order) {
      const i = t.indexOf(s, place + 1);
      expect(i, s).toBeGreaterThan(place);
      place = i;
    }
  });

  it("değeri olmayan alan gizlenir; ertelenmiş satır yüzdesiz", () => {
    const bare: ContextDumpFull = {
      ...c,
      notlar: [],
      bolumler: [],
      kategoriler: [
        ...c.kategoriler.filter((k) => k.g === "dolu"),
        {
          ad: "MCP tools (deferred)",
          deger: "406.8k",
          oran: "",
          renk: "",
          g: "bos",
          token: 406_800,
          ertelenmis: true,
        },
      ],
    };
    const html = render(bare);
    expect(html).not.toContain("data-otomatik-ozet");
    expect(html).not.toContain("data-context-bolum");
    expect(html).not.toMatch(/data-tur="(free|buffer)"/);
    expect(html).toMatch(/data-kategori="MCP tools \(deferred\)" data-tur="deferred"/);
    expect(text(html)).toMatch(/406\.8K\|*—/);
  });

  it("Türkçe: yüzde işareti önde, kategori adları çevrilir", () => {
    const g = globalThis as { __wsDil?: string };
    g.__wsDil = "tr";
    try {
      const t = text(render(c));
      expect(t).toContain("%14 kullanıldı");
      expect(t).toContain("Sistem araçları");
      expect(t).toContain("Otomatik özetleme");
      expect(t).toContain("%0,7");
      expect(panelToken(123_100)).toBe("123,1K");
    } finally {
      g.__wsDil = "en";
    }
    expect([
      panelToken(1_000_000),
      panelToken(33),
      panelPercent("<0.1%"),
      panelPercent(""),
    ]).toEqual(["1M", "33", "<0.1%", ""]);
    expect(formatShort(54_900)).toBe("54.9k");
  });
});

describe("bağlam katmanı: canlı döküm (2026-12-06)", () => {
  const at = (m: number) => new Date(Date.UTC(2026, 11, 4, 12, m)).toISOString();
  const son = (m: number) => ({ cacheRead: 1, cacheWritten: 0, input: 0, output: 0, time: at(m) });
  const ctx = (m: number) => ({
    time: at(m),
    total: 60_000,
    window: 400_000,
    categories: [
      { name: "System prompt", token: 6_000, kind: "used" },
      { name: "System tools", token: 30_000, kind: "used" },
      { name: "Messages", token: 24_000, kind: "used" },
      { name: "Free space", token: 307_000, kind: "free" },
      { name: "Autocompact buffer", token: 33_000, kind: "buffer" },
    ],
    memory: [],
  });
  const lang = globalThis as { __wsDil?: string };
  let before: string | undefined;
  beforeAll(() => {
    before = lang.__wsDil;
    lang.__wsDil = "tr";
  });
  afterAll(() => {
    lang.__wsDil = before;
  });
  const render = (dump: Parameters<typeof ContextView>[0]["dump"], token = 40_000) =>
    renderToStaticMarkup(createElement(ContextView, { rol: "calisan1", token, dump }));
  const text = (html: string) => html.replace(/<[^>]+>/g, "|");

  it("canlı toplam ölçümden farklıysa mesajlar canlıdan tahmin edilir, 'tahmini' işareti", () => {
    const html = render({
      son: son(7),
      context: ctx(6),
      live: { total: 100_000, window: 400_000, time: at(7) },
    });
    expect(html).toContain("data-tahmini");
    expect(text(html)).toContain("%25 kullanıldı");
    expect(text(html)).toContain("100K / 400K");
    // Mesajlar = 100K − (6K + 30K) = 64K; sabit kategoriler ölçümdeki gibi.
    expect(html).toMatch(/data-kategori="Messages"[^]*?64K/);
    expect(html).toMatch(/data-kategori="System tools"[^]*?30K/);
    expect(html).not.toContain("data-olcum");
  });

  it("canlı toplam ölçümle aynıysa döküm olduğu gibi, işaretsiz", () => {
    const html = render(
      { context: ctx(6), live: { total: 60_000, window: 400_000, time: at(6) } },
      60_000,
    );
    expect(html).not.toContain("data-tahmini");
    expect(text(html)).toContain("60K / 400K");
  });

  it("ölçüm hiç yoksa canlı yüzde ve 'boşalınca ölçülecek' notu; /context ipucu yok", () => {
    const html = render({ son: son(5), live: { total: 40_000, window: 400_000, time: at(5) } });
    expect(text(html)).toContain("%10 kullanıldı");
    expect(html).toContain("Çalışan boşalınca ölçülecek");
    expect(html).not.toContain("/context");
  });

  it("sunucunun ölçüm durumu (elle istek) not olarak görünür", () => {
    const html = render({
      son: son(5),
      context: ctx(6),
      measurement: { status: "olculuyor", time: at(6) },
    });
    expect(html).toContain('data-olcum="olculuyor"');
  });

  it("ölçüm canlı veriden yeniyse (düzeltme /context'i az önce geldi) işaretsiz ölçüm", () => {
    const html = render({
      context: ctx(6),
      live: { total: 100_000, window: 400_000, time: at(5) },
    });
    expect(html).not.toContain("data-tahmini");
    expect(text(html)).toContain("60K / 400K");
  });
  it("halka katmanı ölçüm istemez (POST yok)", () => {
    const src = readFileSync(resolve(__dirname, "context-view.tsx"), "utf8");
    expect(src).not.toMatch(/method:\s*"POST"/);
  });
});
