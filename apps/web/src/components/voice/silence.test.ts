import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SILENCE_MS,
  SilenceCounter,
  FOLLOW_UP_WINDOW_MS,
  silenceActive,
  readSilenceDuration,
  readFollowUpDuration,
} from "./silence";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const counter = (close: () => void, ms?: number) => new SilenceCounter(close, ms, () => Date.now());

describe("kendiliğinden kapanma", () => {
  it("varsayılan 60 sn; ayar sn olarak okunur, geçersizse varsayılan", () => {
    expect(SILENCE_MS).toBe(60_000);
    expect(readSilenceDuration(null)).toBe(60_000);
    expect(readSilenceDuration("")).toBe(60_000);
    expect(readSilenceDuration("abc")).toBe(60_000);
    expect(readSilenceDuration("2")).toBe(60_000);
    expect(readSilenceDuration("120")).toBe(120_000);
  });

  it("yalnızca boşta dinlerken işler", () => {
    const b = { playing: false, konusuyor: false, serverStatus: "dinliyor" as const };
    expect(silenceActive(b)).toBe(true);
    expect(silenceActive({ ...b, playing: true })).toBe(false);
    expect(silenceActive({ ...b, konusuyor: true })).toBe(false);
    expect(silenceActive({ ...b, utterancePending: true })).toBe(false);
    for (const d of ["yaziya", "dusunuyor", "konusuyor"] as const)
      expect(silenceActive({ ...b, serverStatus: d })).toBe(false);
  });

  it("açılıştan sonra hiç konuşulmazsa 60 sn'de kapatır", () => {
    const close = vi.fn();
    counter(close).update(true);
    vi.advanceTimersByTime(59_999);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("asistanın son sesi bittikten 60 sn sonra kapatır", () => {
    const close = vi.fn();
    const s = counter(close);
    s.update(false, true); // asistan konuşuyor
    vi.advanceTimersByTime(90_000);
    expect(close).not.toHaveBeenCalled();
    s.update(true, false); // ses bitti, dinliyor
    vi.advanceTimersByTime(59_999);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("tekrar eden güncellemeler sayacı uzatmaz", () => {
    const close = vi.fn();
    const s = counter(close);
    s.update(true);
    vi.advanceTimersByTime(40_000);
    s.update(true);
    vi.advanceTimersByTime(20_000);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("cevaplanmayan söz (sessiz cevap) süreyi sıfırlamaz", () => {
    const close = vi.fn();
    const s = counter(close);
    s.update(true);
    vi.advanceTimersByTime(50_000);
    s.update(false); // biri konuştu, koordinatör düşünüyor
    vi.advanceTimersByTime(5_000);
    s.update(true); // sessiz cevap: ses yok, yeniden dinliyor
    vi.advanceTimersByTime(4_999);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("süre dolarken konuşma sürüyorsa beklenir, söz cevapsız kalırsa hemen kapanır", () => {
    const close = vi.fn();
    const s = counter(close);
    s.update(true);
    vi.advanceTimersByTime(55_000);
    s.durdur(); // kullanıcı konuşmaya başladı
    vi.advanceTimersByTime(30_000); // uzun söz: sayaç işlemez
    expect(close).not.toHaveBeenCalled();
    s.update(true); // cevapsız kaldı, boşta
    vi.advanceTimersByTime(0);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("cevaplanan söz (asistan konuştu) süreyi yeniler", () => {
    const close = vi.fn();
    const s = counter(close);
    s.update(true);
    vi.advanceTimersByTime(55_000);
    s.update(false); // düşünüyor
    vi.advanceTimersByTime(3_000);
    s.update(false, true); // cevap çalıyor
    vi.advanceTimersByTime(4_000);
    s.update(true, false); // bitti
    vi.advanceTimersByTime(59_999);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("süre ayarlanabilir; işleyen sayaç yeni süreye uyar", () => {
    const close = vi.fn();
    counter(close, 3_000).update(true);
    vi.advanceTimersByTime(3_000);
    expect(close).toHaveBeenCalledTimes(1);

    close.mockClear();
    const s = counter(close);
    s.update(true);
    vi.advanceTimersByTime(20_000);
    s.setDuration(30_000);
    vi.advanceTimersByTime(9_999);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("takip penceresi", () => {
  it("varsayılan 10 sn; ayar sn olarak okunur, geçersizse varsayılan", () => {
    expect(FOLLOW_UP_WINDOW_MS).toBe(10_000);
    expect(readFollowUpDuration(null)).toBe(10_000);
    expect(readFollowUpDuration("abc")).toBe(10_000);
    expect(readFollowUpDuration("0")).toBe(10_000);
    expect(readFollowUpDuration("20")).toBe(20_000);
  });

  it("mod açılınca pencere başlar, 10 sn sonra kapanır", () => {
    const s = counter(() => {});
    s.update(true);
    vi.advanceTimersByTime(10_000);
    expect(s.windowInside(FOLLOW_UP_WINDOW_MS)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.windowInside(FOLLOW_UP_WINDOW_MS)).toBe(false);
  });

  it("asistan konuşurken ve sesi bittikten sonraki 10 sn pencere içidir", () => {
    const s = counter(() => {});
    vi.advanceTimersByTime(30_000);
    expect(s.windowInside(FOLLOW_UP_WINDOW_MS)).toBe(false);
    s.update(false, true); // asistan konuşuyor
    vi.advanceTimersByTime(20_000);
    expect(s.windowInside(FOLLOW_UP_WINDOW_MS)).toBe(true);
    s.update(true, false); // ses bitti
    vi.advanceTimersByTime(9_000);
    expect(s.windowInside(FOLLOW_UP_WINDOW_MS)).toBe(true);
    vi.advanceTimersByTime(2_000);
    expect(s.windowInside(FOLLOW_UP_WINDOW_MS)).toBe(false);
  });

  it("sessiz geçen söz ne pencereyi ne kapanma sayacını yeniler", () => {
    const close = vi.fn();
    const s = counter(close);
    s.update(true);
    vi.advanceTimersByTime(30_000);
    // Pencere dışında söz: kullanıcı konuşur, sunucu düşünür, koordinatör sessiz kalır (ses yok).
    expect(s.windowInside(FOLLOW_UP_WINDOW_MS)).toBe(false);
    s.update(false); // konuşuyor
    vi.advanceTimersByTime(5_000);
    s.update(false); // düşünüyor
    vi.advanceTimersByTime(5_000);
    s.update(true); // yoksayıldı: sessiz, yeniden dinliyor
    expect(s.windowInside(FOLLOW_UP_WINDOW_MS)).toBe(false);
    vi.advanceTimersByTime(19_999);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
