import { describe, expect, it } from "vitest";
import type { TaskCourse } from "@workspace/shared";
import type { ShutdownProgress } from "./team-shutdown";
import { type ProgressData, pillText, lines, upperStatus } from "./task-progress-view";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const MINUTES = 60_000;

const is = (o: Partial<TaskCourse> & { role: string }): TaskCourse => ({
  no: 1,
  project: "workspace",
  topic: "Ekip sayfası",
  status: "calisiyor",
  done: false,
  basladi: NOW - 30 * MINUTES,
  sureMs: 30 * MINUTES,
  asama: { complete: 2, total: 4, name: "Testleri yazıyor" },
  steps: null,
  simdi: "Testleri yazıyor",
  tahmin: { altMs: 10 * MINUTES, ustMs: 20 * MINUTES, dayanak: "adım 2/4 hızına göre" },
  kapat: {
    status: "yarida",
    items: ["work turn is cut short", "2 dosya kaydedilmemiş"],
    surer: true,
  },
  ...o,
});

const data = (tasks: TaskCourse[], shutdown: ShutdownProgress | null = null): ProgressData => ({
  gidisat: {
    tasks: tasks,
    ongoing: tasks.filter((i) => !i.done).length,
    enGec:
      tasks.every((i) => i.tahmin) && tasks.length
        ? { altMs: 10 * MINUTES, ustMs: 20 * MINUTES }
        : null,
    guvenli: tasks.every((i) => i.kapat.status === "guvenli"),
    sahipsizAgir: [],
    adlar: { calisan1: "Pixel", calisan2: "Byte" },
    simdi: {},
    canli: true,
    now: NOW,
  },
  kapanis: shutdown,
});

const preparation = (o: Partial<ShutdownProgress>): ShutdownProgress => ({
  surum: 1,
  pid: 1,
  basladi: NOW - 20_000,
  guncellendi: NOW - 1_000,
  asama: "suruyor",
  bekleMs: 600_000,
  uyeler: [],
  ...o,
});

describe("iş gidişatı görünümü", () => {
  it("düğme: iş sürse de düğme adı (iş bilgisi sohbet panelinde); hazırlıkta telefonda kısa", () => {
    expect(pillText(data([is({ role: "calisan1" })]), NOW)).toEqual({
      metin: "Kapatacağım",
      ton: "idle",
    });
    expect(pillText(data([is({ role: "calisan1" })]), NOW, true).metin).toBe("Kapatacağım");
    // telefonda başlık kesilmesin: hazırlık ve bitiş de kısa
    const uy = (id: string, ready: boolean) => ({ id, label: id, hazir: ready, devirNotu: true });
    const two = preparation({ uyeler: [uy("calisan1", true), uy("calisan2", false)] });
    expect(pillText(data([], two), NOW, true).metin).toBe("1/2");
    expect(pillText(data([], { ...two, asama: "bitti" }), NOW, true).metin).toBe("Hazır");
    expect(pillText(data([], preparation({})), NOW, true).metin).toBe("Hazırlık");
    expect(pillText(data([]), NOW)).toEqual({ metin: "Kapatacağım", ton: "idle" });
    expect(pillText(null, NOW).metin).toBe("Kapatacağım");
  });

  it("hap: hazırlıkta sayaç, üye listesi gelmeden 0/0 değil; bitince Kapatabilirsiniz", () => {
    expect(pillText(data([], preparation({})), NOW).metin).toBe("Hazırlanıyor…");
    const u = (id: string, ready: boolean) => ({ id, label: id, hazir: ready, devirNotu: true });
    expect(
      pillText(data([], preparation({ uyeler: [u("calisan1", true), u("calisan2", false)] })), NOW)
        .metin,
    ).toBe("Hazırlanıyor 1/2");
    expect(
      pillText(data([], preparation({ asama: "bitti", uyeler: [u("calisan1", true)] })), NOW),
    ).toEqual({ metin: "Kapatabilirsiniz", ton: "done" });
    // eski bitmiş hazırlık hapı etkilemez
    expect(
      pillText(data([], preparation({ asama: "bitti", guncellendi: NOW - 11 * MINUTES })), NOW)
        .metin,
    ).toBe("Kapatacağım");
  });

  it("satır: yalnız kapatma hükmü (ilerleme yok); yarıda ama sürerse amber, tekrar eden madde yok", () => {
    const [s] = lines(data([is({ role: "calisan1" })]), NOW);
    expect(Object.keys(s!).sort()).toEqual(["ad", "id", "kapat", "konu", "preparation"]);
    expect(s).toMatchObject({
      ad: "Pixel",
      kapat: {
        ton: "waiting",
        metin: "Kapatınca: yarıda kalır",
        ayrinti: "2 dosya kaydedilmemiş · açılınca kendiliğinden sürer",
      },
    });
    // Eski kayıtların Türkçe maddesi de tekrar edilmez.
    const [old] = lines(
      data([
        is({
          role: "calisan1",
          kapat: {
            status: "yarida",
            items: ["çalışma turu yarıda kalır", "2 dosya kaydedilmemiş"],
            surer: true,
          },
        }),
      ]),
      NOW,
    );
    expect(old!.kapat!.ayrinti).toBe("2 dosya kaydedilmemiş · açılınca kendiliğinden sürer");
    const doesNotLast = lines(
      data([is({ role: "calisan1", kapat: { status: "yarida", items: [], surer: false } })]),
      NOW,
    )[0]!;
    expect(doesNotLast.kapat!.ton).toBe("error");
  });

  it("hazırlıkta satırlar üye durumunu taşır; işi olmayan üye de listelenir", () => {
    const v = data(
      [is({ role: "calisan1" })],
      preparation({
        uyeler: [
          {
            id: "calisan1",
            label: "Pixel",
            hazir: false,
            devirNotu: false,
            durum: "bekleniyor",
            neden: "not bekleniyor",
          },
          {
            id: "calisan5",
            label: "Bolt",
            hazir: false,
            devirNotu: false,
            durum: "takildi",
            neden: "izin istemi bekliyor",
          },
        ],
      }),
    );
    const s = lines(v, NOW);
    expect(s[0]!.preparation).toEqual({
      ton: "running",
      metin: "Toparlıyor…",
      ayrinti: "not bekleniyor",
    });
    expect(s[1]).toMatchObject({ ad: "Bolt", preparation: { ton: "error", metin: "Takıldı" } });
  });

  it("üst durum: güvenli / dikkat / yarıda", () => {
    expect(upperStatus(data([]))).toEqual({ ton: "done", metin: "Şimdi kapatmak güvenli" });
    expect(
      upperStatus(
        data([is({ role: "calisan1", kapat: { status: "dikkat", items: [], surer: false } })]),
      ).metin,
    ).toBe("1 işte dikkat");
    expect(upperStatus(data([is({ role: "calisan1" })]))).toEqual({
      ton: "waiting",
      metin: "1 iş yarıda kalır",
    });
  });
});

describe("iş gidişatı görünümü: biten iş", () => {
  const finished = is({
    role: "calisan2",
    no: 2,
    status: "teslim",
    done: true,
    sureMs: 42 * MINUTES,
    asama: null,
    simdi: null,
    tahmin: null,
    kapat: { status: "guvenli", items: [], surer: false },
  });

  it("biten işin kapanış satırı yok: kapatmak onu yarıda bırakmaz", () => {
    expect(lines(data([finished]), NOW)).toEqual([]);
    expect(lines(data([is({ role: "calisan1" }), finished]), NOW).map((s) => s.id)).toEqual([
      "calisan1",
    ]);
  });

  it("hap ve üst durum yalnız süren işleri sayar: yalnız biten iş varsa düğme adı ve güvenli", () => {
    expect(pillText(data([finished]), NOW)).toMatchObject({ ton: "idle" });
    expect(upperStatus(data([finished]))).toMatchObject({ ton: "done" });
    expect(upperStatus(data([is({ role: "calisan1" }), finished]))).toMatchObject({
      ton: "waiting",
    });
  });
});
