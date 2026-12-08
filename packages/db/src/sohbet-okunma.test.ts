import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ChatItem } from "@workspace/shared";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { upsertChatItem } from "./sohbet";
import {
  unreadMap,
  unreadSignature,
  unreadType,
  chatRead,
  chatReadRead,
} from "./sohbet-okunma";

const time = "2026-10-29T10:00:00.000Z";
const assistant = (id: string): ChatItem => ({ id, at: time, kind: "asistan", text: "tamam" });
const team = (id: string): ChatItem => ({
  id,
  at: time,
  kind: "ekip",
  from: "calisan1",
  text: "x",
});
const system = (id: string): ChatItem => ({ id, at: time, kind: "sistem", text: "bildirim" });
const silentSystem = (id: string): ChatItem => ({
  id,
  at: time,
  kind: "sistem",
  text: "Koordinatör oturumu kapandı; yeniden başlatılıyor.",
  silent: true,
});
const user = (id: string): ChatItem => ({ id, at: time, kind: "kullanici", text: "selam" });
const result = (id: string): ChatItem => ({
  id,
  at: time,
  kind: "sonuc",
  text: "",
  title: "Bitti",
  items: [],
});
const question = (id: string, status: "bekliyor" | "cevaplandi" = "bekliyor"): ChatItem => ({
  id,
  at: time,
  kind: "soru",
  text: "Renk?",
  questions: [],
  status: status,
});

describe("okunmamış türü", () => {
  const t = (...items: ChatItem[]) =>
    unreadType(
      items.map((o) => ({
        tur: o.kind,
        durum: o.kind === "soru" ? o.status : null,
        sessiz: o.kind === "sistem" && !!o.silent,
      })),
    );

  it("kullanıcı mesajı ve araç satırı gösterge çıkarmaz", () => {
    expect(t()).toBeNull();
    expect(t(user("k"))).toBeNull();
    expect(unreadType([{ tur: "kullanici" }, { tur: "arac" }, { tur: "arac" }])).toBeNull();
  });

  it("koordinatör mesajı ve sistem bildirimi kırmızı (yeni)", () => {
    expect(t(assistant("a"))).toBe("yeni");
    expect(t(system("s"))).toBe("yeni");
  });

  it("ekip mesajı sessiz tur açar: ne kendisi ne koordinatörün düz cevabı gösterge çıkarır", () => {
    expect(t(team("e"))).toBeNull();
    expect(t(team("e"), assistant("a"))).toBeNull();
    expect(t(team("e1"), assistant("a1"), team("e2"), assistant("a2"))).toBeNull();
    // o turdaki sonuç kartı ve soru yine sayılır
    expect(t(team("e"), result("r"))).toBe("sonuc");
    expect(t(team("e"), assistant("a"), question("q"))).toBe("soru");
    expect(t(team("e"), question("q", "cevaplandi"))).toBe("yeni");
    // kullanıcı mesajı turu eskisi gibi; önceki gerçek tur korunur
    expect(t(user("k"), assistant("a"))).toBe("yeni");
    expect(t(team("e"), user("k"), assistant("a"))).toBe("yeni");
    expect(t(assistant("a"), team("e"), assistant("a2"))).toBe("yeni");
  });

  it("sessiz sistem notu (oturum yaşam döngüsü) ve ona verilen cevap gösterge çıkarmaz", () => {
    expect(t(silentSystem("s"))).toBeNull();
    expect(t(silentSystem("s"), assistant("a"))).toBeNull();
    // sessiz tur yalnız koordinatör metnini susturur: soru ve sonuç kartı sayılır
    expect(t(silentSystem("s"), team("e"))).toBeNull();
    expect(t(silentSystem("s"), result("r"))).toBe("sonuc");
    expect(t(silentSystem("s"), question("q"))).toBe("soru");
    // önceki gerçek tur korunur
    expect(t(assistant("a"), silentSystem("s"))).toBe("yeni");
  });

  it("sonuç kartı turu yeşil: tetikleyen ekip cevabı ve kapanış cümlesi aynı turda", () => {
    expect(t(result("r"))).toBe("sonuc");
    expect(t(team("e"), assistant("a1"), result("r"), assistant("a2"))).toBe("sonuc");
  });

  it("bekleyen soru sarı ve her şeyden önce gelir; cevaplanmış soru kırmızı", () => {
    expect(t(result("r"), assistant("a"), question("q"))).toBe("soru");
    expect(t(question("q"), team("e"))).toBe("soru");
    expect(t(question("q", "cevaplandi"), team("e"))).toBe("yeni");
    expect(t(question("q", "cevaplandi"))).toBe("yeni");
  });

  it("öncelik: soru > yeni > sonuc", () => {
    // Sonuç turundan sonra ayrı bir sistem bildirimi: kırmızı.
    expect(t(team("e"), result("r"), system("s"))).toBe("yeni");
    // Sonuçtan önce ayrı bir tur (kullanıcı mesajıyla bölünmüş) kırmızı: yine kırmızı.
    expect(t(assistant("a"), user("k"), result("r"))).toBe("yeni");
  });
});

describe("okunma kaydı", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const open = () => {
    dir = mkdtempSync(join(tmpdir(), "ws-okunma-"));
    return openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
  };

  it("ilk kullanımda geçmiş okunmuş sayılır; yeni öğe göstergeyi çıkarır, okununca kalkar", () => {
    const { db, sqlite } = open();
    upsertChatItem(db, assistant("eski"), "robot");
    upsertChatItem(db, assistant("genel-eski"));
    expect(unreadMap(db)).toEqual({});

    upsertChatItem(db, assistant("a1"), "robot");
    upsertChatItem(db, question("q1"), "oyun");
    upsertChatItem(db, result("r1"));
    expect(unreadMap(db)).toEqual({ robot: "yeni", oyun: "soru", "": "sonuc" });

    chatRead(db, "robot");
    chatRead(db, null);
    expect(unreadMap(db)).toEqual({ oyun: "soru" });

    // Soru başka cihazdan cevaplanınca (aynı kimlikle güncellenir) kırmızıya döner.
    upsertChatItem(db, question("q1", "cevaplandi"), "oyun");
    expect(unreadMap(db)).toEqual({ oyun: "yeni" });
    sqlite.close();
  });

  it("sessiz sistem notu ve ekip mesajı kayıtta da gösterge çıkarmaz; gerçek mesaj çıkarır", () => {
    const { db, sqlite } = open();
    chatRead(db, "robot");
    upsertChatItem(db, silentSystem("s1"), "robot");
    expect(unreadMap(db)).toEqual({});
    upsertChatItem(db, team("e1"), "robot");
    upsertChatItem(db, assistant("a1"), "robot");
    expect(unreadMap(db)).toEqual({});
    upsertChatItem(db, result("r1"), "robot");
    expect(unreadMap(db)).toEqual({ robot: "sonuc" });
    upsertChatItem(db, system("s2"), "robot");
    expect(unreadMap(db)).toEqual({ robot: "yeni" });
    sqlite.close();
  });

  it("öğeye kadar okur, geri gitmez; kayıt yeniden açılışta korunur", () => {
    const { db, sqlite } = open();
    chatRead(db, "robot");
    upsertChatItem(db, assistant("a1"), "robot");
    upsertChatItem(db, assistant("a2"), "robot");
    chatRead(db, "robot", "a1");
    expect(unreadMap(db)).toEqual({ robot: "yeni" });
    chatRead(db, "robot", "a2");
    const later = chatReadRead(db)!.robot;
    // Eski sekmeden geç gelen istek okumayı geri almaz.
    chatRead(db, "robot", "a1");
    expect(chatReadRead(db)!.robot).toBe(later);
    sqlite.close();

    const again = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    expect(unreadMap(again.db)).toEqual({});
    again.sqlite.close();
  });

  it("imza yeni öğe, soru durumu ve okumayla değişir", () => {
    const { db, sqlite } = open();
    const i0 = unreadSignature(db);
    upsertChatItem(db, question("q"), "robot");
    const i1 = unreadSignature(db);
    expect(i1).not.toBe(i0);
    upsertChatItem(db, question("q", "cevaplandi"), "robot");
    const i2 = unreadSignature(db);
    expect(i2).not.toBe(i1);
    chatRead(db, "robot");
    expect(unreadSignature(db)).not.toBe(i2);
    sqlite.close();
  });
});
