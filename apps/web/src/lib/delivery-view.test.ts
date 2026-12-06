import { describe, expect, it } from "vitest";
import type { Delivery } from "./deliveries";
import {
  thisMonthCount,
  parseCsv,
  filter,
  browse,
  previewType,
  changeSelection,
  selectAfterDelete,
  sort,
  calendarLevel,
  dateGroup,
  dateGroups,
  deliveryCalendar,
} from "./delivery-view";

const now = Date.parse("2026-10-07T09:00:00Z"); // İstanbul 12:00
const d = (name: string, modifiedAt: string, size = 1, project = "a"): Delivery => ({
  project,
  projectName: project,
  accentColor: null,
  path: name,
  name,
  size,
  modifiedAt,
});

describe("teslim görünümü", () => {
  const files = [
    d("rapor.pdf", "2026-10-07T08:00:00Z", 30),
    d("kol.png", "2026-10-06T08:00:00Z", 10, "b"),
    d("notlar.md", "2026-10-03T08:00:00Z", 5),
    d("eski.csv", "2026-08-01T08:00:00Z", 50),
  ];

  it("tarih grupları: bugün, dün, bu hafta, daha eski", () => {
    expect(dateGroup("2026-10-06T22:30:00Z", now)).toBe("bugun"); // İstanbul 7 Ekim 01:30
    expect(dateGroups(sort(files, "yeni"), now).map((g) => [g.grup, g.files.length])).toEqual([
      ["bugun", 1],
      ["dun", 1],
      ["hafta", 1],
      ["eski", 1],
    ]);
  });

  it("filtre ve sıralama", () => {
    expect(filter(files, { sorgu: "", proje: "b", tur: null }).map((f) => f.name)).toEqual([
      "kol.png",
    ]);
    expect(filter(files, { sorgu: "", proje: null, tur: "pdf" })).toHaveLength(1);
    expect(sort(files, "boyut")[0]!.name).toBe("eski.csv");
    expect(sort(files, "ad").map((f) => f.name)[0]).toBe("eski.csv");
    expect(sort(files, "eski")[0]!.name).toBe("eski.csv");
  });

  it("önizleme türü ve CSV", () => {
    expect(previewType("a.PNG")).toBe("gorsel");
    expect(previewType("a.tsv")).toBe("tablo");
    expect(previewType("firmware.ino")).toBe("kod");
    expect(previewType("kol.stl")).toBe("model");
    expect(previewType("ofis.GLB")).toBe("model");
    expect(previewType("kol.step")).toBe("yok");
    expect(parseCsv('ad,not\n"Ali, Veli","dedi ""merhaba"""\nx,y\n')).toEqual([
      ["ad", "not"],
      ["Ali, Veli", 'dedi "merhaba"'],
      ["x", "y"],
    ]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("klavye gezinmesi sınırlarda kalır", () => {
    expect(browse(0, 10, "ArrowRight", 4)).toBe(1);
    expect(browse(1, 10, "ArrowDown", 4)).toBe(5);
    expect(browse(8, 10, "ArrowDown", 4)).toBe(9);
    expect(browse(0, 10, "ArrowUp", 4)).toBe(0);
    expect(browse(-1, 10, "ArrowDown", 4)).toBe(0);
    expect(browse(3, 10, "End", 4)).toBe(9);
  });
});

describe("secimDegistir", () => {
  const s = ["a", "b", "c", "d", "e"];
  it("tek tık tersine çevirir, Shift aralığı ekler", () => {
    expect([...changeSelection(new Set(), s, null, "b", false)]).toEqual(["b"]);
    expect([...changeSelection(new Set(["b"]), s, "b", "b", false)]).toEqual([]);
    expect([...changeSelection(new Set(["b"]), s, "b", "d", true)].sort()).toEqual(["b", "c", "d"]);
    expect([...changeSelection(new Set(["d"]), s, "d", "a", true)].sort()).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect([...changeSelection(new Set(), s, "yok", "c", true)]).toEqual(["c"]);
  });
});

describe("silinceSecilecek", () => {
  const s = ["a", "b", "c", "d"];
  it("silinen seçilinin yerine sonraki, yoksa önceki komşuyu verir", () => {
    expect(selectAfterDelete(s, "b", new Set(["b", "c"]))).toBe("d");
    expect(selectAfterDelete(s, "d", new Set(["d"]))).toBe("c");
    expect(selectAfterDelete(s, "a", new Set(s))).toBeNull();
    expect(selectAfterDelete(s, "a", new Set(["b"]))).toBe("a");
    expect(selectAfterDelete(s, null, new Set(["b"]))).toBeNull();
  });
});

describe("teslim takvimi", () => {
  // 2026-10-07 Çarşamba (İstanbul).
  const files = [
    d("a.png", "2026-10-07T08:00:00Z"),
    d("b.png", "2026-10-07T06:00:00Z"),
    d("c.pdf", "2026-10-05T21:30:00Z"), // İstanbul'da 6 Ekim 00:30
    d("eski.pdf", "2026-09-28T10:00:00Z"),
  ];

  it("sütunlar Pazartesi başlar, bugünün haftası en sağda", () => {
    const t = deliveryCalendar(files, now, 2);
    expect(t).toHaveLength(2);
    expect(t[0]![0]!.gun).toBe("2026-09-28");
    expect(t[1]![0]!.gun).toBe("2026-10-05");
    expect(t[1]![6]!.gun).toBe("2026-10-11");
  });

  it("günleri yerel saate göre sayar, gelecek günleri işaretler", () => {
    const last = deliveryCalendar(files, now, 2)[1]!;
    expect(last.map((g) => g.n)).toEqual([0, 1, 2, 0, 0, 0, 0]);
    expect(last.map((g) => g.future)).toEqual([false, false, false, true, true, true, true]);
    expect(deliveryCalendar(files, now, 2)[0]![0]!.n).toBe(1);
  });

  it("yoğunluk seviyeleri ve bu ay sayısı", () => {
    expect([0, 1, 2, 4, 5, 9, 10, 40].map(calendarLevel)).toEqual([0, 1, 2, 2, 3, 3, 4, 4]);
    expect(thisMonthCount(files, now)).toBe(3);
  });

  it("video dosyaları önizlenir", () => {
    expect(previewType("tanitim.mp4")).toBe("video");
    expect(previewType("kurgu.MOV")).toBe("video");
  });
});
