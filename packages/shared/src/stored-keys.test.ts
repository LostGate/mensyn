import { describe, expect, it } from "vitest";
import { storedRead, storedWrite, withNewKeys } from "./legacy-keys";
import {
  AWARENESS_FILE_KEYS,
  CONTINUE_RECORD_KEYS,
  GATE_REQUEST_KEYS,
  INTERRUPTED_RECORD_KEYS,
  LIMIT_FILE_KEYS,
  SHUTDOWN_MARKER_KEYS,
  SHUTDOWN_PROGRESS_KEYS,
  SHUTDOWN_SNAPSHOT_KEYS,
  WORK_GATE_STATUS_KEYS,
  VERSION_STATUS_KEYS,
  VERSION_TRIGGER_KEYS,
  BAD_VERSION_KEYS,
  TERMINAL_VERSION_KEYS,
  UPDATES_FILE_KEYS,
  UPDATE_REQUESTS_KEYS,
  DELIVERY_RECORD_KEYS,
  SERVER_INFO_KEYS,
} from "./stored-keys";

// Her dosya: eski biçimli dosya eski (bellek içi) adlarla okunur, yeni biçimli de; yazım iki adı da içerir.
const cases = [
  {
    name: "awareness",
    table: AWARENESS_FILE_KEYS,
    old: {
      guncellendi: "t",
      bagli: true,
      uyeler: [
        {
          id: "a",
          durum: "bosta",
          eylem: "x",
          sonEtkinlik: null,
          isler: [{ proje: "p", ozet: "o", verildi: "v" }],
        },
      ],
      uyarilar: [],
      sonGuncelleme: null,
      sonOlaylar: [{ tur: "k", metin: "m", zaman: "z" }],
      kalici: {
        isler: [{ uye: "a", proje: null, verildi: 1, ozet: "o", calisti: true, bildirildi: [] }],
        mainler: { s: "1" },
        gorulen: [],
      },
    },
    newKeys: ["updated", "connected", "members", "recentEvents", "persistent"],
  },
  {
    name: "shutdown snapshot",
    table: SHUTDOWN_SNAPSHOT_KEYS,
    old: {
      surum: 1,
      zaman: 5,
      koordinatorPid: 9,
      sunucu: "1@x",
      uyeler: [
        {
          id: "a",
          calisiyor: true,
          eylem: null,
          is: { no: 1, proje: "p", konu: "k", koordinator: "c", depo: "d", worktree: null },
        },
      ],
    },
    newKeys: ["version", "time", "coordinatorPid", "server", "members"],
  },
  {
    name: "shutdown marker",
    table: SHUTDOWN_MARKER_KEYS,
    old: { zaman: 5, sunucu: null, uyeler: [{ id: "a", hazir: true, devirNotu: null }] },
    newKeys: ["time", "server", "members"],
  },
  {
    name: "shutdown progress",
    table: SHUTDOWN_PROGRESS_KEYS,
    old: {
      surum: 1,
      pid: 1,
      basladi: 1,
      guncellendi: 2,
      asama: "suruyor",
      bekleMs: 3,
      uyeler: [{ id: "a", label: "A", hazir: false, devirNotu: null, durum: "bekleniyor" }],
    },
    newKeys: ["version", "startedAt", "updated", "stage", "waitMs", "members"],
  },
  {
    name: "continue record",
    table: CONTINUE_RECORD_KEYS,
    old: {
      pid: 1,
      zaman: 2,
      hedef: "h",
      uyeler: [{ id: "a", proje: "p", isli: true, mesaj: "m", koordinator: "c", isNo: 4 }],
      ayniSurec: true,
    },
    newKeys: ["time", "target", "members", "sameProcess"],
  },
  {
    name: "interrupted",
    table: INTERRUPTED_RECORD_KEYS,
    old: { zaman: 1, hedef: "h", oturumlar: [null, "p"] },
    newKeys: ["time", "target", "sessions"],
  },
  {
    name: "limit",
    table: LIMIT_FILE_KEYS,
    old: {
      surum: 1,
      guncellendi: "t",
      bekleyenler: [
        {
          id: "a",
          ad: "A",
          sid: "s",
          record: "r",
          sifirlanma: null,
          metin: "m",
          algilandi: "t",
          gonderim: { zaman: "z", record: "r" },
          deneme: 1,
        },
      ],
      sonDevam: { zaman: "z", oturumlar: ["a"] },
    },
    newKeys: ["version", "updated", "pending", "lastContinue"],
  },
  {
    name: "gate status",
    table: WORK_GATE_STATUS_KEYS,
    old: { acik: true, acildi: 1, zaman: 2, sunucu: null, pid: 3, neden: null },
    newKeys: ["open", "openedAt", "time", "server", "reason"],
  },
  {
    name: "gate request",
    table: GATE_REQUEST_KEYS,
    old: { zaman: 1, kaynak: "arayuz" },
    newKeys: ["time", "source"],
  },
  {
    name: "claude versions status",
    table: VERSION_STATUS_KEYS,
    old: {
      aktif: { sdk: "0.3.1", cli: "2.1.1", yol: "C:/x" },
      kotu: ["0.3.0"],
      silinecek: [],
      sonKontrol: "t",
      enYeni: "0.3.2",
      ortamHatasi: { sdk: "0.3.0", sayi: 2, hata: "EPERM" },
    },
    newKeys: ["active", "bad", "toDelete", "lastCheck", "newest", "environmentError"],
  },
  {
    name: "claude versions trigger",
    table: VERSION_TRIGGER_KEYS,
    old: { zaman: "t", rol: "calisan1", mevcut: "2.1.1", gereken: "2.1.5" },
    newKeys: ["time", "role", "current", "required"],
  },
  {
    name: "claude versions bad",
    table: BAD_VERSION_KEYS,
    old: { zaman: "t", neden: "x", bitis: "b", tur: "acilis", kod: 1, sayi: 2 },
    newKeys: ["time", "reason", "endsAt", "kind", "code", "count"],
  },
  {
    name: "claude versions terminal",
    table: TERMINAL_VERSION_KEYS,
    old: { sdk: "0.3.1", cli: "2.1.1", zaman: "t" },
    newKeys: ["time"],
  },
  {
    name: "anthropic updates",
    table: UPDATES_FILE_KEYS,
    old: {
      kayitlar: [
        {
          id: "1",
          tarih: "2026-12-01",
          kaynak: "claude-code",
          baslik: "b",
          ozet: "o",
          oneri: { ozellik: "f", nerede: "n", kazanc: "k" },
          baglanti: "u",
          ogeler: ["x"],
          eklendi: "t",
        },
      ],
      durum: { sonKontrol: "t", gorulen: ["x"], hatalar: {} },
    },
    newKeys: ["records", "status"],
  },
  {
    name: "update requests",
    table: UPDATE_REQUESTS_KEYS,
    old: { istenen: { a: "t" } },
    newKeys: ["requested"],
  },
  {
    name: "delivery record",
    table: DELIVERY_RECORD_KEYS,
    old: { boyut: 1, mtimeMs: 2, ozet: "h", degisti: "t" },
    newKeys: ["size", "hash", "changedAt"],
  },
  {
    name: "terminal server info",
    table: SERVER_INFO_KEYS,
    old: { pid: 1, port: 2, anahtar: "k", commit: null, baslangic: "t" },
    newKeys: ["key", "startedAt"],
  },
];

describe.each(cases)("dosya alan adları: $name", ({ table, old, newKeys }) => {
  it("eski biçimli dosya aynen okunur", () => {
    expect(storedRead(old, table)).toEqual(old);
  });
  it("yalnız yeni adlı dosya da aynı değere döner", () => {
    expect(storedRead(withNewKeys(old, table), table)).toEqual(old);
  });
  it("yazım yeni ve eski adları birlikte taşır; ikisinden de aynı değer okunur", () => {
    const written = storedWrite<Record<string, unknown>>(old, table);
    for (const k of newKeys) expect(written).toHaveProperty(k);
    for (const k of Object.keys(old)) expect(written).toHaveProperty(k);
    expect(storedRead(written, table)).toEqual(old);
  });
});
