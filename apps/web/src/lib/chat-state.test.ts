import { describe, expect, it } from "vitest";
import { contextView, emptyState, group, chatReducer, chatPath } from "./chat-state";

const z = "2026-09-27T10:00:00.000Z";

describe("sohbetReducer", () => {
  it("geçmişi yükler ve akışla gelen parçaları ekler", () => {
    let s = chatReducer(emptyState, {
      t: "gecmis",
      items: [{ id: "1", at: z, kind: "kullanici", text: "selam" }],
      permissions: [],
      running: true,
    });
    s = chatReducer(s, {
      t: "mesaj",
      item: { id: "2", at: z, kind: "asistan", text: "Mer", done: false },
    });
    s = chatReducer(s, { t: "parca", id: "2", text: "haba" });
    expect(s.ogeler.map((o) => o.text)).toEqual(["selam", "Merhaba"]);
    s = chatReducer(s, {
      t: "mesaj",
      item: { id: "2", at: z, kind: "asistan", text: "Merhaba!", done: true },
    });
    expect(s.ogeler).toHaveLength(2);
    expect(s.ogeler[1]).toMatchObject({ text: "Merhaba!", done: true });
  });

  it("eski sayfa başa eklenir (yinelenen atılır), geç gelen sayfa yok sayılır; özet satırı güncellenir", () => {
    const k = (id: string) => ({ id, at: z, kind: "kullanici" as const, text: id });
    let s = chatReducer(emptyState, {
      t: "gecmis",
      items: [k("3"), k("4")],
      permissions: [],
      running: false,
      previous: { summary: "- özet", summaryAt: z, hasOlder: true },
    });
    expect(s.onceki).toEqual({ summary: "- özet", summaryAt: z, hasOlder: true });
    s = chatReducer(s, {
      t: "eski",
      before: "3",
      items: [k("1"), k("2"), k("3")],
      hasOlder: false,
    });
    expect(s.ogeler.map((o) => o.id)).toEqual(["1", "2", "3", "4"]);
    expect(s.onceki?.hasOlder).toBe(false);
    // ekranın başı değiştiyse eski cevap uygulanmaz
    expect(chatReducer(s, { t: "eski", before: "3", items: [k("0")], hasOlder: true })).toBe(s);
    s = chatReducer(s, { t: "onceki", summary: "- yeni", summaryAt: "2026-10-30T00:00:00.000Z" });
    expect(s.onceki).toMatchObject({ summary: "- yeni", hasOlder: false });
    expect(s.ogeler).toHaveLength(4);
  });

  it("bilinmeyen id'ye gelen parça yeni asistan öğesi açar", () => {
    const s = chatReducer(emptyState, { t: "parca", id: "x", text: "a" });
    expect(s.ogeler[0]).toMatchObject({ id: "x", kind: "asistan", text: "a", done: false });
  });

  it("izinleri id ile günceller, durumu ve eylemi tutar", () => {
    let s = chatReducer(emptyState, {
      t: "izin",
      permission: { id: "i", tool: "Bash", summary: "git push", status: "bekliyor" },
    });
    s = chatReducer(s, {
      t: "izin",
      permission: { id: "i", tool: "Bash", summary: "git push", status: "ret" },
    });
    expect(s.izinler).toEqual([{ id: "i", tool: "Bash", summary: "git push", status: "ret" }]);
    s = chatReducer(s, { t: "durum", running: true, action: "Okunuyor" });
    expect(s).toMatchObject({ calisiyor: true, eylem: "Okunuyor" });
    s = chatReducer(s, { t: "durum", running: false });
    expect(s.eylem).toBeUndefined();
  });
});

describe("grupla", () => {
  it("art arda araç çağrılarını birleştirir", () => {
    const g = group([
      { id: "a", at: z, kind: "arac", name: "Read", summary: "x", text: "" },
      { id: "b", at: z, kind: "arac", name: "Bash", summary: "y", text: "" },
      { id: "c", at: z, kind: "asistan", text: "tamam" },
      { id: "d", at: z, kind: "arac", name: "Edit", summary: "z", text: "" },
    ]);
    expect(g.map((x) => x.tur)).toEqual(["araclar", "oge", "araclar"]);
    expect(g[0]!.tur === "araclar" && g[0]!.ogeler).toHaveLength(2);
  });
});

describe("proje bağlamı", () => {
  it("seçime göre ws yolu: proje → /sohbet?proje=<slug>, yok → genel /sohbet", () => {
    expect(chatPath("roblox")).toBe("/sohbet?proje=roblox");
    expect(chatPath(null)).toBe("/sohbet");
    expect(chatPath("../kotu")).toBe("/sohbet"); // geçersiz slug genel oturuma düşer
  });

  it("gecmis çerçevesindeki bağlam durumda saklanır; yeni oturumun geçmişi eskisinin yerine geçer", () => {
    let s = chatReducer(emptyState, {
      t: "gecmis",
      items: [{ id: "1", at: z, kind: "kullanici", text: "genel" }],
      permissions: [],
      running: false,
      context: { project: null, name: "Genel", color: null },
    });
    expect(s.baglam).toEqual({ project: null, name: "Genel", color: null });
    s = chatReducer(s, {
      t: "gecmis",
      items: [{ id: "9", at: z, kind: "kullanici", text: "roblox" }],
      permissions: [],
      running: false,
      context: { project: "roblox", name: "Roblox", color: "green" },
    });
    expect(s.ogeler.map((o) => o.text)).toEqual(["roblox"]);
    expect(s.baglam?.name).toBe("Roblox");
  });

  it("başlık bağlamı: sunucunun bildirdiği (seçimle aynı proje) önce; yoksa seçim; seçim yoksa Genel (nötr)", () => {
    const server = { project: "roblox", name: "Roblox Oyunu", color: "green" };
    expect(contextView(server, { project: "roblox", name: "Roblox", color: "blue" })).toEqual(
      server,
    );
    // proje değişti, yeni oturumun gecmis'i henüz gelmedi: eski sunucu bağlamı gösterilmez
    expect(
      contextView(server, { project: "ornek-proje", name: "Sample Robotics", color: "blue" }),
    ).toEqual({
      project: "ornek-proje",
      name: "Sample Robotics",
      color: "blue",
    });
    expect(contextView(undefined, { project: null })).toEqual({
      project: null,
      name: "Genel",
      color: null,
    });
  });
});
