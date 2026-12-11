import { describe, expect, it } from "vitest";
import type { ActionType } from "@/lib/workshop/status";
import { deliveredLabel, terminalBadge, waitingLabel } from "./terminal-badge";
import { idleInfo, progress, cardState } from "./team-card";
import { teamMembers } from "@/components/command-center/team-panel";

const z = "2026-10-10T10:00:00Z";
const action = (type: ActionType, detail?: string, recipient?: string) => ({
  running: true,
  action: {
    kind: type,
    time: z,
    ...(detail ? { detail: detail } : {}),
    ...(recipient ? { recipient: recipient } : {}),
  },
});

describe("terminalRozeti", () => {
  it("koordinatörün eylemi → kart durumu ve etiketi", () => {
    const table: [ActionType, string, string][] = [
      ["okuyor", "okuyor", "Dosya okuyor"],
      ["arama", "okuyor", "Dosya okuyor"],
      ["arastiriyor", "web", "Web'de arıyor"],
      ["yaziyor", "duzenliyor", "Düzenliyor"],
      ["komut", "komut", "Komut çalıştırıyor"],
      ["test", "test", "Test çalıştırıyor"],
      ["belge", "belge", "Belge hazırlıyor"],
      ["render", "render", "Render alıyor"],
      ["gorsel", "gorsel", "Görsel üretiyor"],
      ["bekliyor", "yardimci", "Yardımcıları bekliyor"],
      ["onay", "onay", "Onay bekliyor"],
      ["cevap", "cevap", "Cevabınızı bekliyor"],
      ["dusunuyor", "dusunuyor", "Düşünüyor"],
      ["yenileniyor", "yenileniyor", "Terminal yenileniyor"],
    ];
    for (const [e, type, label] of table)
      expect(terminalBadge("acik", action(e)), e).toMatchObject({ kind: type, label: label });
  });

  it("koordinatöre yönlenen soru: kullanıcıyı değil koordinatörü bekliyor", () => {
    const routed = {
      running: false,
      action: { kind: "cevap" as const, time: z, routedTo: "koordinator" },
    };
    expect(terminalBadge("acik", routed)).toMatchObject({
      kind: "waiting",
      label: "Koordinatörü bekliyor",
      text: "Koordinatörün cevabını bekliyor",
    });
  });

  it("ayrıntı: dosya, komut, yardımcı sayısı; mesajda alıcı", () => {
    expect(terminalBadge("acik", action("yaziyor", "terminal-pane.tsx"))).toEqual({
      kind: "duzenliyor",
      label: "Düzenliyor",
      detail: "terminal-pane.tsx",
      text: "Düzenliyor · terminal-pane.tsx",
    });
    expect(terminalBadge("acik", action("bekliyor", "3 yardımcı ajan")).text).toBe(
      "Yardımcıları bekliyor · 3 yardımcı ajan",
    );
    // Yalnız arka plan komutu (ör. render): yardımcı demez, komutun adını gösterir.
    expect(terminalBadge("acik", action("arkaplan", "Render'ı başlat"))).toMatchObject({
      kind: "yardimci",
      label: "Arka planda komut çalışıyor",
      text: "Arka planda komut çalışıyor · Render'ı başlat",
    });
    expect(terminalBadge("acik", action("mesaj", "x", "calisan6")).detail).toBe("@calisan6");
  });

  it("bağlantı önce gelir: kopuk Hata, kapalı, yeniden bağlanırken yenileniyor", () => {
    expect(terminalBadge("kopuk", { running: true })).toEqual({
      kind: "kapali",
      label: "Bağlantı yok",
      detail: "",
      text: "Bağlantı yok",
    });
    expect(terminalBadge("kapali", undefined).label).toBe("Kapalı");
    expect(terminalBadge("baglaniyor", action("okuyor"), true).kind).toBe("yenileniyor");
    // İlk açılışta bağlanma yenileme sayılmaz.
    expect(terminalBadge("baglaniyor", undefined).kind).toBe("bosta");
  });

  it("eylemsiz çalışan Düşünüyor, değilse Boşta", () => {
    expect(terminalBadge("acik", { running: true }).label).toBe("Düşünüyor");
    expect(terminalBadge("acik", { running: false }).kind).toBe("bosta");
  });

  it("tur bitti, iş sürüyor: Bekliyor (neyi beklediğiyle), izin/cevap önce gelir", () => {
    const since = "2026-12-04T10:00:00.000Z";
    const heavy = { kind: "heavy", job: "test", detail: "vitest", since } as const;
    const b = terminalBadge("acik", { running: false, waiting: heavy });
    expect(b).toEqual({
      kind: "waiting",
      label: "Test bekleniyor",
      detail: "vitest",
      text: "Test bekleniyor · vitest",
    });
    // arka plan komutu sürerken çalışıyor sayılan üye de bekliyor görünür
    const back = {
      running: true,
      action: { kind: "arkaplan" as const, time: since },
      waiting: heavy,
    };
    expect(terminalBadge("acik", back).kind).toBe("waiting");
    expect(
      terminalBadge("acik", {
        running: false,
        action: { kind: "onay", time: since },
        waiting: heavy,
      }).kind,
    ).toBe("onay");
    expect(terminalBadge("kapali", { running: false, waiting: heavy }).kind).toBe("kapali");
    expect(waitingLabel({ ...heavy, queued: true })).toBe("Sırada bekliyor");
    expect(waitingLabel({ ...heavy, job: "render" })).toBe("Render bekleniyor");
    expect(
      waitingLabel({ kind: "task", job: "other", detail: "#12", task: "question", since }),
    ).toBe("Cevap bekliyor");
    expect(waitingLabel({ kind: "task", job: "other", detail: "#12", since })).toBe("Görev açık");
  });

  it("turu bitmiş açık görev: kart boşta, 'Görev açık · başlamadı/durdu' (meşgul değil)", () => {
    const since = "2026-12-11T03:08:00.000Z";
    const openTask = { no: 244, title: "Yaşam döngüsü", started: false, done: 0, total: 5, since };
    const member = { open: true, running: false, lastOutput: null, openTask };
    const b = terminalBadge("acik", member);
    expect(b).toMatchObject({ kind: "bosta", label: "Görev açık · başlamadı", detail: "#244" });
    expect(cardState(b.kind, false)).toBe("bosta");
    expect(
      terminalBadge("acik", { ...member, openTask: { ...openTask, started: true } }).label,
    ).toBe("Görev açık · durdu");
    expect(idleInfo(member, undefined)).toMatchObject({
      teslim: null,
      acik: {
        label: "Görev açık · başlamadı",
        line: "#244 · 0/5 adım · teslim yok",
        short: "#244 · teslim yok",
      },
    });
    const [row] = teamMembers(
      [{ id: "calisan1", label: "Pixel" }],
      { calisan1: member },
      [],
      () => undefined,
      Date.parse(since),
    );
    expect(row).toMatchObject({ durum: "bosta", is: "Görev açık · başlamadı · Yaşam döngüsü" });
  });

  it("bekleyen kart canlı gövdeyle çizilir; şu an satırı beklemedir", () => {
    const since = "2026-12-04T10:00:00.000Z";
    expect(cardState("waiting", false)).toBe("calisiyor");
    const member = {
      open: true,
      running: false,
      lastOutput: null,
      waiting: { kind: "heavy", job: "test", detail: "vitest", since } as const,
    };
    expect(progress(undefined, member).simdi).toBe("vitest");
    const question = {
      ...member,
      waiting: { kind: "task", job: "other", detail: "#12", task: "question", since } as const,
    };
    expect(progress(undefined, question).simdi).toBe("Cevap bekliyor");
  });

  it("teslim etmiş üye boşta görünür; yalnız küçük teslim ibaresi (kart açıksa Onayında)", () => {
    const since = "2026-12-04T10:00:00.000Z";
    const delivered = { no: 12, title: "Kart görünümü", since };
    const member = { open: true, running: false, lastOutput: null, delivered };
    expect(terminalBadge("acik", member).kind).toBe("bosta");
    expect(deliveredLabel(delivered)).toBe("Teslim etti · incelemede");
    expect(deliveredLabel({ ...delivered, card: true })).toBe("Onayında");
    expect(idleInfo(member, undefined).teslim).toBe("Teslim etti · incelemede");
    expect(idleInfo({ open: true, running: false, lastOutput: null }, undefined).teslim).toBeNull();
    // yeni işe başlayınca çalışıyor görünür (ibare yalnız boştaki kartta)
    expect(terminalBadge("acik", { ...member, running: true }).kind).toBe("dusunuyor");
  });

  it("komut merkezi: bekleyen üye boşta değil, ne zamandır beklediğiyle", () => {
    const now = Date.parse("2026-12-04T10:04:00.000Z");
    const since = "2026-12-04T10:00:00.000Z";
    const rows = teamMembers(
      [
        { id: "calisan5", label: "Bolt" },
        { id: "calisan4", label: "Luna" },
      ],
      {
        calisan5: {
          open: true,
          running: false,
          lastOutput: null,
          waiting: { kind: "heavy", job: "test", detail: "work land", since },
        },
        calisan4: { open: true, running: false, lastOutput: null },
      },
      [],
      () => undefined,
      now,
    );
    expect(rows[0]).toMatchObject({ durum: "waiting", etiket: "Test bekleniyor" });
    expect(rows[0]!.sure).not.toBe("—");
    expect(rows[1]!.durum).toBe("bosta");
  });

  it("komut merkezi: teslim etmiş üye boşta, ikinci satırda teslim ibaresi", () => {
    const now = Date.parse("2026-12-04T10:04:00.000Z");
    const since = "2026-12-04T10:00:00.000Z";
    const rows = teamMembers(
      [{ id: "calisan5", label: "Bolt" }],
      {
        calisan5: {
          open: true,
          running: false,
          lastOutput: null,
          delivered: { no: 12, title: "Kart", since, card: true },
        },
      },
      [],
      () => undefined,
      now,
    );
    expect(rows[0]).toMatchObject({ durum: "bosta", is: "Onayında · Kart" });
    expect(rows[0]).not.toHaveProperty("etiket");
  });
});
