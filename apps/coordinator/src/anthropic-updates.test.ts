import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { UPDATE_FILE } from "@workspace/shared";
import {
  UpdateTracking,
  ERROR_INTERVAL_MS,
  SOURCE_ADDRESSES,
  CHECK_INTERVAL_MS,
  resolveAnswer,
  parseChangelog,
  readFile,
  parseNews,
  englishDate,
  recordPrompt,
  npmDates,
  batches,
  parsePlatform,
  profileSections,
  parseApp,
  sameNovelty,
  modelKeys,
  fixPageNames,
  dedupe,
  type RawItem,
} from "./anthropic-updates";
import type { UpdateRecord } from "@workspace/shared";
import { updateFilePath, readUpdates } from "../../web/src/lib/updates";

// Sentetik örnekler: kaynakların yapısını taklit eder (gerçek sayfa içeriği kopyalanmaz).
const CHANGELOG = `# Changelog

## 2.1.12

- Added a thing
- Fixed another thing

## 2.1.11

- Older change

## 2.1.1

- Very old
`;
const NPM = JSON.stringify({
  time: {
    created: "2025-01-01T00:00:00Z",
    "2.1.12": "2026-11-17T20:00:00Z",
    "2.1.11": "2026-11-10T10:00:00Z",
    "2.1.1": "2026-08-01T10:00:00Z",
  },
});
const PLATFORM = `---
title: Release notes
---

Intro text.

### November 17, 2026

* We've launched [Feature A](https://example.com/a) in beta. More detail here.
* Second bullet about \`model-x\`.

### October 1, 2026

* Old bullet.
`;
const APP = `<h2 id="h_m">November 2026</h2>
<h3 id="h_aa">November 17, 2026</h3><p><b>Choose a release channel</b></p><p>You can now pick &quot;Latest&quot;.</p>
<h3 id="h_bb">November 12, 2026</h3><p>Meetings beta.</p>
<h2 id="h_o">October 2026</h2><h3 id="h_cc">September 1, 2026</h3><p>Old.</p>`;
const NEWS = `<main><article class="featured"><header><p><a class="cat" href="/news/announcements">Announcements</a></p><time>Nov 9, 2026</time></header>
<a href="/claude-new-model"><h2>Introducing Claude New Model</h2><p>Our best model.</p></a></article>
<article class="tile"><header><p><a href="/news/product">Product</a></p><time>Oct 26, 2026</time></header><a href="/news/thing"><h3>A thing &amp; more</h3></a></article>
<div><a href="/features/story"><h3>Story</h3></a><div><time>Sep 21, 2026</time></div></div><div role="region" aria-label="Story details"><div><div>Sep 21, 2026</div></div><a href="/features/story"><h3>Story</h3></a></div>
</main>`;

const T0 = Date.parse("2026-11-19T09:00:00Z");

describe("ayrıştırıcılar", () => {
  it("İngilizce tarih", () => {
    expect(englishDate("Nov 9, 2026")).toBe("2026-11-09");
    expect(englishDate("November 17, 2026")).toBe("2026-11-17");
    expect(englishDate("yok")).toBeNull();
  });

  it("CHANGELOG: sürüm başına öğe, tarih npm'den, GitHub çapası", () => {
    const o = parseChangelog(CHANGELOG, npmDates(NPM));
    expect(o.map((x) => x.id)).toEqual([
      "claude-code:2.1.12",
      "claude-code:2.1.11",
      "claude-code:2.1.1",
    ]);
    expect(o[0]).toMatchObject({ tarih: "2026-11-17", baglanti: expect.stringMatching(/#2112$/) });
    expect(o[0]!.metin).toContain("Added a thing");
    expect(parseChangelog(CHANGELOG)[0]!.tarih).toBeNull();
  });

  it("Platform notları: her madde ayrı öğe, bağlantı tarih çapasına", () => {
    const o = parsePlatform(PLATFORM);
    expect(o).toHaveLength(3);
    expect(o[0]).toMatchObject({
      kaynak: "platform",
      tarih: "2026-11-17",
      baglanti: `${SOURCE_ADDRESSES.platformPage}#november-17-2026`,
    });
    expect(o[0]!.metin).toContain("Feature A in beta");
    expect(o[0]!.metin).not.toContain("https://example.com");
    // Aynı madde aynı kimliği verir (tekrar kayda girmez).
    expect(parsePlatform(PLATFORM)[1]!.id).toBe(o[1]!.id);
  });

  it("Uygulama notları: tarih başlığı başına öğe, ay başlığında kesilir", () => {
    const o = parseApp(APP);
    expect(o.map((x) => x.tarih)).toEqual(["2026-11-17", "2026-11-12", "2026-09-01"]);
    expect(o[0]!.baslik).toBe("Choose a release channel");
    expect(o[0]!.metin).toContain('"Latest"');
    expect(o[1]!.metin).not.toContain("October");
    expect(o[0]!.baglanti).toMatch(/#h_aa$/);
  });

  it("Haberler: kart tarihi + başlıklı bağlantı, kategori sayfaları atlanır, tekrar yok", () => {
    const o = parseNews(NEWS);
    expect(o.map((x) => [x.tarih, x.baslik, x.baglanti])).toEqual([
      ["2026-11-09", "Introducing Claude New Model", "https://www.anthropic.com/claude-new-model"],
      ["2026-10-26", "A thing & more", "https://www.anthropic.com/news/thing"],
      ["2026-09-21", "Story", "https://www.anthropic.com/features/story"],
    ]);
    expect(o[0]!.metin).toContain("Our best model.");
  });

  it("profilden yalnız istenen bölümler", () => {
    const p = "# P\n## Kim\nx\n## Ekip düzeni\n- a\n## Tasarım zevki\ny\n## Teknik\n- b\n";
    expect(profileSections(p, ["Ekip düzeni", "Teknik"])).toBe(
      "## Ekip düzeni\n- a\n\n## Teknik\n- b",
    );
  });
});

const item = (id: string, date: string, source: RawItem["kaynak"] = "platform"): RawItem => ({
  id,
  kaynak: source,
  tarih: date,
  baslik: id,
  metin: `metin ${id}`,
  baglanti: `https://example.com/${id}`,
});

describe("model cevabı", () => {
  it("geçerli kartlar: tarih ve bağlantı kaynaktan, bilinmeyen kimlik ve eksik alan elenir", () => {
    const items = [item("a", "2026-11-10"), item("b", "2026-11-12")];
    const answer = `Tamam:\n${JSON.stringify({
      kartlar: [
        {
          ogeler: ["a", "b", "uydurma"],
          baslik: "Yeni özellik",
          ozet: "Kısa açıklama.",
          oneri: { ozellik: "X", nerede: "Toplantı", kazanc: "Hız" },
        },
        { ogeler: ["uydurma"], baslik: "Boş", ozet: "x" },
        { ogeler: ["a"], baslik: "Önerisiz", ozet: "Açıklama", oneri: { ozellik: "X" } },
      ],
      atlananlar: [],
    })}`;
    const k = resolveAnswer(answer, "platform", items, new Date(T0))!;
    expect(k).toHaveLength(2);
    expect(k[0]).toMatchObject({
      tarih: "2026-11-12",
      baglanti: "https://example.com/b",
      ogeler: ["a", "b"],
      oneri: { ozellik: "X", nerede: "Toplantı", kazanc: "Hız" },
    });
    expect(k[1]!.oneri).toBeNull();
  });

  it("JSON değilse null (parti sonra yeniden denenir)", () => {
    expect(
      resolveAnswer("üzgünüm", "platform", [item("a", "2026-11-10")], new Date(T0)),
    ).toBeNull();
  });

  it("istem öğeleri, bağlamı ve önceki başlıkları taşır", () => {
    const i = recordPrompt("platform", [item("a", "2026-11-10")], "BAGLAM", ["Eski kart"]);
    expect(i).toContain('<oge id="a" tarih="2026-11-10">');
    expect(i).toContain("BAGLAM");
    expect(i).toContain("- Eski kart");
  });

  it("partiler kaynağa göre ayrılır ve metin sınırında bölünür", () => {
    const long = (id: string) => ({
      ...item(id, "2026-11-10", "claude-code"),
      metin: "x".repeat(30_000),
    });
    const p = batches([long("c1"), item("p1", "2026-11-10"), long("c2")]);
    expect(p.map((x) => x.map((o) => o.id))).toEqual([["c1"], ["c2"], ["p1"]]);
  });
});

function setup(
  o: { pages?: Partial<Record<string, string>>; cevap?: (prompt: string) => string | null } = {},
) {
  const file = join(mkdtempSync(join(tmpdir(), "guncelleme-")), UPDATE_FILE);
  const pages: Record<string, string | undefined> = {
    [SOURCE_ADDRESSES.changelog]: CHANGELOG,
    [SOURCE_ADDRESSES.npm]: NPM,
    [SOURCE_ADDRESSES.platform]: PLATFORM,
    [SOURCE_ADDRESSES.uygulamalar]: APP,
    [SOURCE_ADDRESSES.haberler]: NEWS,
    ...o.pages,
  };
  let now = T0;
  const fetch = vi.fn(async (url: string) => {
    const s = pages[url];
    if (s === undefined) throw new Error("HTTP 503");
    return s;
  });
  // Varsayılan model: partideki her öğeye bir kart.
  const query = vi.fn(async (prompt: string) => {
    if (o.cevap) return o.cevap(prompt);
    const idler = [...prompt.matchAll(/<oge id="([^"]+)"/g)].map((m) => m[1]);
    return JSON.stringify({
      kartlar: idler.map((id) => ({
        ogeler: [id],
        baslik: `Kart ${id}`,
        ozet: "Özet.",
        oneri: null,
      })),
    });
  });
  const tracking = new UpdateTracking({
    dosya: file,
    fetch: fetch,
    sorgu: query,
    context: () => "bağlam",
    log: { info: vi.fn(), warn: vi.fn() },
    now: () => now,
  });
  return {
    dosya: file,
    takip: tracking,
    getir: fetch,
    sorgu: query,
    sayfalar: pages,
    advance: (ms: number) => (now += ms),
  };
}

describe("GuncellemeTakibi", () => {
  it("ilk tur son 30 günü doldurur; eski ve tarihsiz öğeler kayda girmez", async () => {
    const t = setup();
    expect(await t.takip.tick()).toMatchObject({ added: 8 });
    const d = readFile(t.dosya);
    const items = d.kayitlar.flatMap((k) => k.ogeler).sort();
    expect(items).toEqual(
      [
        "claude-code:2.1.11",
        "claude-code:2.1.12",
        "haberler:/claude-new-model",
        "haberler:/news/thing",
        ...parsePlatform(PLATFORM)
          .filter((o) => o.tarih === "2026-11-17")
          .map((o) => o.id),
        ...parseApp(APP)
          .filter((o) => o.tarih! >= "2026-10-20")
          .map((o) => o.id),
      ]
        .sort()
        .filter((x, i, a) => a.indexOf(x) === i),
    );
    // Yeniden eskiye sıralı; kaynak başına bir model çağrısı.
    expect(d.kayitlar[0]!.tarih >= d.kayitlar.at(-1)!.tarih).toBe(true);
    expect(t.sorgu).toHaveBeenCalledTimes(4);
    expect(d.durum.sonBasarili).toBe(d.durum.sonKontrol);
  });

  it("günde bir kez bakar; yenilik yoksa kayıt eklemez ve model çağrılmaz", async () => {
    const t = setup();
    await t.takip.tick();
    const first = readFile(t.dosya).kayitlar.length;
    t.advance(CHECK_INTERVAL_MS - 60_000);
    expect(await t.takip.tick()).toBeNull();
    expect(t.getir).toHaveBeenCalledTimes(5);
    t.advance(120_000);
    t.sorgu.mockClear();
    expect(await t.takip.tick()).toEqual({ added: 0, yeni: 0 });
    expect(t.sorgu).not.toHaveBeenCalled();
    expect(readFile(t.dosya).kayitlar).toHaveLength(first);
    // Yeni sürüm yokken npm'e gidilmez: ikinci turda 4 istek.
    expect(t.getir).toHaveBeenCalledTimes(9);
  });

  it("yeni sürüm gelince yalnız o kayda girer", async () => {
    const t = setup();
    await t.takip.tick();
    t.advance(CHECK_INTERVAL_MS);
    t.sayfalar[SOURCE_ADDRESSES.changelog] =
      `# Changelog\n\n## 2.1.13\n\n- New flag\n${CHANGELOG.slice(12)}`;
    t.sayfalar[SOURCE_ADDRESSES.npm] = JSON.stringify({
      time: { ...JSON.parse(NPM).time, "2.1.13": "2026-11-20T08:00:00Z" },
    });
    t.sorgu.mockClear();
    expect(await t.takip.tick()).toEqual({ added: 1, yeni: 1 });
    expect(t.sorgu).toHaveBeenCalledTimes(1);
    const d = readFile(t.dosya);
    expect(d.kayitlar[0]).toMatchObject({ tarih: "2026-11-20", ogeler: ["claude-code:2.1.13"] });
  });

  it("model cevap vermezse öğeler görülmüş sayılmaz; bir saat sonra yeniden dener", async () => {
    let broken = true;
    const t = setup({
      cevap: (prompt) =>
        broken
          ? null
          : JSON.stringify({
              kartlar: [...prompt.matchAll(/<oge id="([^"]+)"/g)].map((m) => ({
                ogeler: [m[1]],
                baslik: "K",
                ozet: "Ö",
              })),
            }),
    });
    expect(await t.takip.tick()).toEqual({ added: 0, yeni: expect.any(Number) });
    const d = readFile(t.dosya);
    expect(d.kayitlar).toEqual([]);
    expect(d.durum.sonBasarili).toBeUndefined();
    expect(d.durum.hatalar?.platform).toBe("model reply could not be read");
    t.advance(ERROR_INTERVAL_MS - 60_000);
    expect(await t.takip.tick()).toBeNull();
    t.advance(120_000);
    broken = false;
    expect((await t.takip.tick())!.added).toBe(8);
  });

  it("ulaşılamayan kaynak günü bozmaz, hatası kayda yazılır", async () => {
    const t = setup({ pages: { [SOURCE_ADDRESSES.haberler]: undefined } });
    await t.takip.tick();
    const d = readFile(t.dosya);
    expect(d.durum.hatalar).toEqual({ haberler: "HTTP 503" });
    expect(d.durum.sonBasarili).toBe(d.durum.sonKontrol);
    expect(d.kayitlar.some((k) => k.kaynak === "haberler")).toBe(false);
  });

  it("web aynı dosyayı okur (DB klasöründeki anthropic-guncellemeler.json)", async () => {
    const t = setup();
    await t.takip.tick();
    const dbPath = join(join(t.dosya, ".."), "workspace.db");
    expect(updateFilePath(dbPath)).toBe(t.dosya);
    const w = readUpdates(t.dosya);
    expect(w.kayitlar).toHaveLength(8);
    expect(w.durum.sonKontrol).toBeTruthy();
    expect(readUpdates(join(t.dosya, "..", "yok.json")).kayitlar).toEqual([]);
  });
});

const card = (
  o: Partial<UpdateRecord> & Pick<UpdateRecord, "kaynak" | "baslik">,
): UpdateRecord => ({
  id: `${o.kaynak}-${o.baslik}`,
  tarih: "2026-11-09",
  ozet: "Özet.",
  oneri: null,
  baglanti: `https://example.com/${o.kaynak}`,
  ogeler: [`${o.kaynak}:1`],
  eklendi: "2026-11-19T00:00:00Z",
  ...o,
});

describe("tekilleştirme", () => {
  // Gerçek ilk turdaki çift (2026-11-09): API notu + duyuru aynı modeli anlatıyor.
  const api = card({
    kaynak: "platform",
    baslik: "Uzun ajan işleri için yeni Fable modeli çıktı, fiyatı düştü",
    ozet: "`claude-fable-5-2` zorlu akıl yürütme için yayımlandı.",
  });
  const announcement = card({
    kaynak: "haberler",
    baslik: "Zorlu teknik işler için yeni Fable ve Mythos modelleri çıktı",
    ozet: "Anthropic, `Claude Fable 5.2` ve `Claude Mythos 5.2` modellerini duyurdu.",
    oneri: { ozellik: "`/model`", nerede: "Ekip", kazanc: "Karşılaştırma" },
  });

  it("model adı ve kimliği aynı anahtara iner", () => {
    expect([...modelKeys("`claude-fable-5-2` ve Claude Mythos 5.2")]).toEqual([
      "fable-5.2",
      "mythos-5.2",
    ]);
  });

  it("farklı kaynaktan aynı model tek kart olur: önerili kalır, öğe ve bağlantılar birleşir", () => {
    const l = dedupe([], [api, announcement]);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({
      kaynak: "haberler",
      oneri: announcement.oneri,
      ogeler: ["haberler:1", "platform:1"],
      ekKaynaklar: [{ kaynak: "platform", baglanti: api.baglanti }],
    });
  });

  it("eski turdaki kart yerinde kalır, yeni gelen ona katılır", () => {
    const l = dedupe([api], [announcement]);
    expect(l).toHaveLength(1);
    expect(l[0]!.id).toBe(api.id);
    expect(l[0]!.oneri).toEqual(announcement.oneri);
  });

  it("aynı konu anahtarı ya da çok benzer başlık da birleşir; ayrı yenilikler ve aynı kaynak birleşmez", () => {
    const a = card({
      kaynak: "uygulamalar",
      baslik: "Desktop sürüm kanalı seçilebiliyor",
      konu: "release-channel",
    });
    const b = card({
      kaynak: "haberler",
      baslik: "Tamamen farklı başlık",
      konu: "release-channel",
    });
    expect(sameNovelty(a, b)).toBe(true);
    const c = card({ kaynak: "platform", baslik: "Toplantılara Claude eklenebiliyor" });
    const d = card({ kaynak: "uygulamalar", baslik: "Toplantılara Claude eklenebiliyor artık" });
    expect(sameNovelty(c, d)).toBe(true);
    expect(sameNovelty(c, card({ kaynak: "haberler", baslik: "Singapur ofisi açıldı" }))).toBe(
      false,
    );
    expect(sameNovelty(api, { ...api, id: "x" })).toBe(false);
    expect(sameNovelty(api, { ...announcement, tarih: "2026-11-20" })).toBe(false);
  });
});

describe("Türkçe sayfa adı denetimi", () => {
  it("öneride İngilizce sayfa adı Türkçeye çevrilir, ürün adları kalır", () => {
    expect(fixPageNames("Meeting sekmesindeki günlük özet kartı")).toBe(
      "Gündem sekmesindeki günlük özet kartı",
    );
    expect(fixPageNames("Meeting > Daily summary sekmesi")).toBe("Gündem > Günlük özet sekmesi");
    expect(fixPageNames('"Files" sayfası')).toBe('"Dosyalar" sayfası');
    expect(fixPageNames("Claude Meetings ile toplantıya katılma")).toBe(
      "Claude Meetings ile toplantıya katılma",
    );
  });

  it("model cevabındaki öneri denetimden geçer; istem gerçek sayfa adlarını taşır", () => {
    const o = item("a", "2026-11-10");
    const k = resolveAnswer(
      JSON.stringify({
        kartlar: [
          {
            ogeler: ["a"],
            konu: "Claude Duet!",
            baslik: "B",
            ozet: "Ö",
            oneri: { ozellik: "X", nerede: "Meeting sekmesi", kazanc: "Y" },
          },
        ],
      }),
      "uygulamalar",
      [o],
      new Date(T0),
    )!;
    expect(k[0]!.oneri!.nerede).toBe("Gündem sekmesi");
    expect(k[0]!.konu).toBe("claude-duet");
    const prompt = recordPrompt("platform", [o], "B", []);
    expect(prompt).toContain("- Gündem:");
    expect(prompt).toContain("Bugün, Geçmiş");
  });
});
