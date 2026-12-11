// Ana ekran güncelleme hapı (2026-12-04): güncelleme bitince sayfa yenilenmeden "güncellendi"ye döner,
// süresi dolunca kaybolur; sunucuya ulaşılamasa da bayat "sürüyor" 30 dk sonra düşer.
import { describe, expect, it } from "vitest";
import {
  type UpdateStatus,
  desktopDeferred,
  updateCheckMs,
  updateKey,
  updatePillStatus,
  updatePollStep,
  visibleUpdate,
} from "./update-status";

const at = (hhmm: string) => Date.parse(`2026-12-04T${hhmm}:00Z`);
const record = (status: UpdateStatus["status"], hhmm: string): UpdateStatus => ({
  status,
  commit: status === "basarili" ? "f19c49c" : null,
  message: "",
  time: new Date(at(hhmm)).toISOString(),
});

describe("güncelleme hapı yoklaması", () => {
  it("sürüyor → sunucu yeniden başlarken korunur → güncellendi → süresi dolunca kaybolur", () => {
    const running = record("suruyor", "17:18");
    let key = updateKey(running);
    let current: UpdateStatus | null = running;

    // Güncelleme sürerken sık yoklanır, hap döner.
    let step = updatePollStep(key, current, running, at("17:20"));
    expect(step.pill?.status).toBe("suruyor");
    expect(step.refresh).toBe(false);
    expect(step.nextMs).toBe(5_000);

    // Web yeniden başlıyor: istek düştü, eldeki kayıt korunur.
    step = updatePollStep(key, current, undefined, at("17:36"));
    expect(step.pill?.status).toBe("suruyor");
    current = step.record;

    // Güncelleme bitti: hap elle yenilemeden "güncellendi"ye döner, sayfa bir kez tazelenir.
    const done = record("basarili", "17:37");
    step = updatePollStep(key, current, done, at("17:37"));
    expect(step.pill).toEqual(done);
    expect(step.refresh).toBe(true);
    expect(step.nextMs).toBe(30_000);
    key = step.key;
    current = step.record;

    // Aynı kayıt tekrar gelince ikinci tazeleme yok.
    step = updatePollStep(key, current, done, at("17:40"));
    expect(step.refresh).toBe(false);
    expect(step.pill?.status).toBe("basarili");

    // 10 dk sonra hap kaybolur.
    step = updatePollStep(key, current, done, at("17:47"));
    expect(step.pill).toBeNull();
    // Ali'nin ekranı (18:10): artık rozet yok.
    expect(updatePollStep(key, current, done, at("18:10")).pill).toBeNull();
  });

  it("sunucuya hiç ulaşılamasa da bayat 'sürüyor' 30 dk sonra istemcide düşer", () => {
    const running = record("suruyor", "17:18");
    expect(updatePollStep(updateKey(running), running, undefined, at("17:47")).pill?.status).toBe(
      "suruyor",
    );
    expect(updatePollStep(updateKey(running), running, undefined, at("17:48")).pill).toBeNull();
  });

  it("hata kaydı hapta görünmez, sayfa tazelenir (alttaki uyarı çıkar)", () => {
    const running = record("suruyor", "17:18");
    const undone = record("geri_alindi", "17:30");
    const step = updatePollStep(updateKey(running), running, undone, at("17:31"));
    expect(step.pill).toBeNull();
    expect(step.refresh).toBe(true);
    expect(visibleUpdate(undone, at("23:00"))).toEqual(undone);
  });

  // 2026-12-09: servisler ayaktayken "güncelleme ve geri alma başarısız" kartı saatlerce asılı kaldı.
  it("çalışan sürüm sağlıklıysa hata kartı 10 dk sonra kendiliğinden kalkar, sayfa tazelenir", () => {
    for (const status of ["basarisiz", "geri_alindi"] as const) {
      const failed = record(status, "17:30");
      expect(visibleUpdate(failed, at("17:35"), true)).toEqual(failed);
      expect(visibleUpdate(failed, at("17:41"), true)).toBeNull();
      // Sağlık bilinmiyorsa (koordinatör yazmıyor) kart 24 saat kalır.
      expect(visibleUpdate(failed, at("23:00"), false)).toEqual(failed);
      const shown = updatePollStep("", null, failed, at("17:35"), true);
      expect(shown.refresh).toBe(true);
      expect(updatePollStep(shown.key, failed, failed, at("17:39"), true).refresh).toBe(false);
      const gone = updatePollStep(shown.key, failed, failed, at("17:41"), true);
      expect(gone.refresh).toBe(true);
      expect(updatePollStep(gone.key, failed, failed, at("17:50"), true).refresh).toBe(false);
    }
  });

  it("yeni güncelleme başlayınca seyrek yoklamada da yakalanır", () => {
    expect(updateCheckMs(null, at("12:00"))).toBe(30_000);
    const step = updatePollStep("", null, record("planlandi", "12:00"), at("12:00"));
    expect(step.pill?.status).toBe("planlandi");
    expect(step.refresh).toBe(true);
    expect(step.nextMs).toBe(5_000);
  });

  it("timeı okunamayan kayıt gösterilmez", () => {
    expect(
      updatePillStatus({ ...record("suruyor", "12:00"), time: "bozuk" }, at("12:00")),
    ).toBeNull();
  });
});

describe("ertelenmiş masaüstü güncellemesi", () => {
  it("başarılı kayıtta betiğin işareti varsa hap bunu söyler", () => {
    const ok = record("basarili", "17:20");
    expect(desktopDeferred(ok)).toBe(false);
    const deferred = {
      ...ok,
      message:
        "Yeni sürüm canlıda; terminaller açık kaldı. Masaüstü uygulaması kapatılıp açılınca güncellenecek (masaustu-ertelendi).",
    };
    expect(desktopDeferred(deferred)).toBe(true);
    expect(desktopDeferred({ ...deferred, status: "geri_alindi" })).toBe(false);
    expect(desktopDeferred(null)).toBe(false);
  });
});
