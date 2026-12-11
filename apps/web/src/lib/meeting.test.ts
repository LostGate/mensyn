// Toplantı sayfası: terminal tuş planı (Claude Code 2.1.283'te ölçülen davranış), soru kartı cevabının
// seçimlere çevrilmesi, proje özetinin tek satırları ve sayfanın kabuğa bağlı olması.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { TeamSurveyQuestion } from "@workspace/db";
import { selectionFromAnswer } from "./meeting-survey";
import {
  surveySummary,
  surveyKeys,
  screenSurveyKeys,
  permissionKeys,
  textKeys,
} from "./meeting-answer";
import { doneLine } from "./meeting-data";

const color: TeamSurveyQuestion = {
  question: "Hangi renk?",
  title: "Renk",
  options: [
    { label: "Kırmızı", description: "" },
    { label: "Mavi (Önerilen)", description: "" },
  ],
  multi: false,
};
const fruit: TeamSurveyQuestion = {
  question: "Hangi meyveler?",
  title: "Meyve",
  options: [
    { label: "Elma", description: "" },
    { label: "Armut, yerli", description: "" },
    { label: "Kiraz", description: "" },
  ],
  multi: true,
};

describe("terminal tuş planı", () => {
  it("izin: numara seçer, ret Esc", () => {
    expect(permissionKeys(1)).toEqual(["1"]);
    expect(permissionKeys("ret")).toEqual(["\x1b"]);
  });

  it("düz metin: tek satır + ayrı Enter", () => {
    expect(textKeys("evet\ncommit'le")).toEqual(["evet commit'le", "\r"]);
  });

  it("tek soru tek seçim: yalnız numara (seçim gönderir)", () => {
    expect(surveyKeys([color], [{ selected: [1] }])).toEqual(["2"]);
  });

  it("tek soru serbest metin: Type something + metin + Enter", () => {
    expect(surveyKeys([color], [{ selected: [], other: "Yeşil tonu" }])).toEqual([
      "3",
      "Yeşil tonu",
      "\r",
    ]);
  });

  it("çok soru: tek seçim ilerler, çoklu seçim işaretler + Tab, sonda gözden geçirme 1", () => {
    expect(surveyKeys([color, fruit], [{ selected: [0] }, { selected: [2, 0] }])).toEqual([
      "1",
      "1",
      "3",
      "\t",
      "1",
    ]);
  });

  it("atla: Esc; geçersiz cevap reddedilir", () => {
    expect(surveyKeys([color], null)).toEqual(["\x1b"]);
    expect(() => surveyKeys([color], [{ selected: [5] }])).toThrow();
    expect(() => surveyKeys([color], [{ selected: [0, 1] }])).toThrow();
    expect(() => surveyKeys([fruit], [{ selected: [] }])).toThrow();
    expect(() => surveyKeys([color, fruit], [{ selected: [0] }])).toThrow();
  });

  it("özet metni", () => {
    expect(surveySummary([color, fruit], [{ selected: [1] }, { selected: [0, 2] }])).toBe(
      "Hangi renk? → Mavi (Önerilen) · Hangi meyveler? → Elma, Kiraz",
    );
  });
});

describe("soru kartı cevabı → seçim", () => {
  it("etiketler eşlenir; virgüllü etiket bölünmez; kalan Diğer", () => {
    expect(selectionFromAnswer(color, "Mavi (Önerilen)")).toEqual({ selected: [1] });
    expect(selectionFromAnswer(fruit, "Elma, Armut, yerli")).toEqual({ selected: [0, 1] });
    expect(selectionFromAnswer(fruit, "Kiraz, çilek")).toEqual({ selected: [2], other: "çilek" });
    // Tek seçimde serbest metin seçimin yerini alır.
    expect(selectionFromAnswer(color, "Yeşil")).toEqual({ selected: [], other: "Yeşil" });
  });
});

describe("teslim satırı", () => {
  it("teslim mesajından Bitti satırı", () => {
    expect(
      doneLine("[workspace] #111 birleşti.\nBitti: Ekip kartları hızlandı · Dosyalar: a.ts"),
    ).toBe("Ekip kartları hızlandı");
    expect(doneLine("[workspace] testler koşuyor")).toBeNull();
  });
});

describe("kabuk bağlantısı", () => {
  it("Toplantı kenar çubuğunda ve alt sekmede, rozetle; sayfa ve API'ler var", () => {
    const root = join(__dirname, "..");
    const shell = readFileSync(join(root, "components", "app-shell.tsx"), "utf8");
    expect(shell).toMatch(/href="\/toplanti"/);
    expect(shell).toMatch(/id: "toplanti", href: "\/toplanti"/);
    expect(shell.match(/<MeetingBadge/g)?.length).toBe(2);
    for (const path of [
      ["app", "(kabuk)", "toplanti", "page.tsx"],
      ["app", "api", "meeting", "stream", "route.ts"],
      ["app", "api", "meeting", "answer", "route.ts"],
      ["app", "api", "meeting", "message", "route.ts"],
    ])
      expect(() => readFileSync(join(root, ...path))).not.toThrow();
    expect(readFileSync(join(root, "app", "api", "live", "route.ts"), "utf8")).toMatch(
      /event: toplanti/,
    );
  });
});

describe("ekrandaki soru kartı tuşları", () => {
  const card = (multi: boolean) => ({
    kind: "ekran-anket" as const,
    tabs: [],
    question: {
      text: "S?",
      title: "",
      multi: multi,
      options: [
        { no: 1, label: "A", description: "", ...(multi ? { marked: true } : {}) },
        { no: 2, label: "B", description: "", ...(multi ? { marked: false } : {}) },
      ],
      otherNo: 3,
    },
  });
  it("tek seçim, serbest metin, çoklu fark + Tab, gözden geçirme, atla", () => {
    expect(screenSurveyKeys(card(false), { action: "sec", choice: [2] })).toEqual(["2"]);
    expect(screenSurveyKeys(card(false), { action: "sec", choice: [], other: "C" })).toEqual([
      "3",
      "C",
      "\r",
    ]);
    // Ekranda A işaretli; istenen yalnız B → A kaldırılır, B işaretlenir.
    expect(screenSurveyKeys(card(true), { action: "sec", choice: [2] })).toEqual(["1", "2", "\t"]);
    expect(screenSurveyKeys({ ...card(false), question: null }, { action: "gonder" })).toEqual([
      "1",
    ]);
    expect(screenSurveyKeys(card(false), { action: "atla" })).toEqual(["\x1b"]);
    expect(() => screenSurveyKeys(card(false), { action: "sec", choice: [9] })).toThrow();
    expect(() => screenSurveyKeys(card(false), { action: "gonder" })).toThrow();
  });
});

describe("bekletilen mesaj tuşları (Claude Code 2.1.332)", () => {
  it("ilet: ↑ ↓ Enter; reddet: Esc; her zaman ilet: Ctrl+X a, bekle, ↓, Enter", () => {
    expect(permissionKeys(1, "bekletilen-mesaj")).toEqual(["\x1b[A", "\x1b[B", "\r"]);
    expect(permissionKeys(2, "bekletilen-mesaj")).toEqual(["\x1b"]);
    expect(permissionKeys("ret", "bekletilen-mesaj")).toEqual(["\x1b"]);
    const always = permissionKeys(3, "bekletilen-mesaj");
    expect(always.filter((t) => typeof t === "string")).toEqual(["\x18", "a", "\x1b[B", "\r"]);
    // Onay ekranı 700 ms girdiyi yok sayar: ↓'den önce en az o kadar bekleme.
    expect(always[2]).toEqual({ waitingMs: expect.any(Number) });
    expect((always[2] as { waitingMs: number }).waitingMs).toBeGreaterThanOrEqual(700);
    expect(() => permissionKeys(4, "bekletilen-mesaj")).toThrow();
  });

  it("sıradan izin istemi değişmedi: numara", () => {
    expect(permissionKeys(2)).toEqual(["2"]);
  });
});
