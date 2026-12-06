import { describe, expect, it } from "vitest";
import {
  CORRECTION,
  DAY_MS,
  resolveBranchOpening,
  computeScorecard,
  resolveMainReflog,
  sessionUsage,
  chatCorrections,
  singleRepos,
  type Delivery,
} from "./scorecard";

const now = Date.parse("2026-09-28T12:00:00+03:00");
const hour = (h: number) => now - h * 3600_000;
const iso = (t: number) => new Date(t).toISOString();

describe("reflog çözme", () => {
  it("main reflog'undan yalnızca calisma teslimlerini alır", () => {
    const output = [
      "main@{2026-09-27T23:29:21+03:00}\tmerge yazilim3/ses-cizirti: Fast-forward",
      "main@{2026-09-27T22:39:31+03:00}\tcommit: Fix typo",
      "main@{2026-09-27T22:36:00+03:00}\tmerge yazilim2/atolye-yazilim3: Fast-forward",
      "main@{2026-09-27T20:00:00+03:00}\tmerge feature: Merge made by the 'ort' strategy.",
      "main@{2026-09-27T19:00:00+03:00}\tmerge calisan4/genel-is: Fast-forward",
      "",
    ].join("\n");
    expect(resolveMainReflog("sistem", output)).toEqual([
      {
        depo: "sistem",
        dal: "yazilim3/ses-cizirti",
        rol: "calisan3", // eski uzman dalı yeni çalışana sayılır
        konu: "ses-cizirti",
        zaman: Date.parse("2026-09-27T23:29:21+03:00"),
      },
      {
        depo: "sistem",
        dal: "yazilim2/atolye-yazilim3",
        rol: "calisan2",
        konu: "atolye-yazilim3",
        zaman: Date.parse("2026-09-27T22:36:00+03:00"),
      },
      {
        depo: "sistem",
        dal: "calisan4/genel-is",
        rol: "calisan4",
        konu: "genel-is",
        zaman: Date.parse("2026-09-27T19:00:00+03:00"),
      },
    ]);
  });

  it("dal açılışını 'Created from' kaydından okur, yoksa en eski kayıttan", () => {
    const a =
      "d@{2026-09-27T21:47:08+03:00}\tcommit: X\nd@{2026-09-27T21:34:53+03:00}\tbranch: Created from main\n";
    expect(resolveBranchOpening(a)).toBe(Date.parse("2026-09-27T21:34:53+03:00"));
    expect(resolveBranchOpening("d@{2026-09-27T21:00:00+03:00}\tcommit: Y\n")).toBe(
      Date.parse("2026-09-27T21:00:00+03:00"),
    );
    expect(resolveBranchOpening("")).toBeNull();
  });
});

describe("oturum kullanımı", () => {
  it("aralıktaki asistan mesajlarını mesaj kimliğine göre bir kez sayar, önbellek okumasını katmaz", () => {
    const line = (t: number, id: string, usage: object) =>
      JSON.stringify({ type: "assistant", timestamp: iso(t), message: { id, usage } });
    const u = {
      input_tokens: 10,
      output_tokens: 100,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: 50_000,
    };
    const jsonl = [
      line(hour(5), "m1", u),
      line(hour(5), "m1", u), // aynı mesajın ikinci içerik parçası
      line(hour(4), "m2", { input_tokens: 5, output_tokens: 5 }),
      line(hour(30), "m0", u), // aralık dışında
      JSON.stringify({ type: "user", timestamp: iso(hour(5)), message: { usage: u } }),
      "bozuk satır {",
    ].join("\n");
    expect(sessionUsage(jsonl, hour(10), hour(1))).toBe(1110 + 10);
  });
});

describe("karne", () => {
  const t = (role: string, topic: string, h: number, repo = "sistem"): Delivery => ({
    depo: repo,
    dal: `${role}/${topic}`,
    rol: role,
    konu: topic,
    zaman: hour(h),
  });

  it("tamamlanan, ortalama süre, ilk seferde kabul ve düzeltme", () => {
    const deliveries = [
      t("calisan1", "a", 10),
      t("calisan1", "b", 8),
      t("calisan1", "b", 6), // b yeniden teslim → 1 düzeltme
      t("calisan1", "c", 30 * 24), // pencere dışı
      t("calisan2", "x", 2),
      t("calisan1", "a", 1, "robot-projesi"), // aynı ad, başka depo: ayrı iş
    ];
    const opening = new Map([
      ["sistem\tcalisan1/a", hour(12)], // 2 sa
      ["sistem\tcalisan1/b", hour(12)], // 4 sa
    ]);
    const k = computeScorecard({
      roller: ["calisan1", "calisan2", "calisan6"],
      teslimler: deliveries,
      acilis: opening,
      kullanim: (role, start, bit) =>
        role === "calisan1" ? Math.round((bit - start) / 3600_000) * 1000 : null,
      simdi: now,
    });
    const y = k.find((s) => s.rol === "calisan1")!;
    expect(y.tamamlanan).toBe(3);
    expect(y.duzeltme).toBe(1);
    expect(y.ilkSeferdeKabul).toBeCloseTo(2 / 3);
    expect(y.ortalamaSureMs).toBe(3 * 3600_000);
    expect(y.sureOlculen).toBe(2);
    // a: 12→10 sa = 2000; b: 12→6 sa (son teslime kadar) = 6000
    expect(y.isBasinaToken).toBe(4000);
    expect(k.find((s) => s.rol === "calisan2")).toMatchObject({
      tamamlanan: 1,
      ortalamaSureMs: null,
      ilkSeferdeKabul: 1,
      isBasinaToken: null,
    });
    expect(k.find((s) => s.rol === "calisan6")).toMatchObject({
      tamamlanan: 0,
      ilkSeferdeKabul: null,
    });
  });

  it("pencere dışında başlayan işin pencere içindeki yeniden teslimi düzeltme sayılır, iş sayılmaz", () => {
    const k = computeScorecard({
      roller: ["calisan4"],
      teslimler: [t("calisan4", "m", 9 * 24), t("calisan4", "m", 2)],
      acilis: new Map(),
      simdi: now,
    });
    expect(k[0]).toMatchObject({ tamamlanan: 0, duzeltme: 1 });
    expect(DAY_MS).toBe(86_400_000);
  });
});

describe("depolar", () => {
  it("aynı git deposunu (worktree ya da proje kaydı) bir kez sayar", () => {
    const common: Record<string, string> = {
      "C:/Workspace/sistem": "C:/Workspace/sistem/.git",
      [String.raw`C:\Workspace\sistem`]: String.raw`C:\Workspace\sistem\.git`,
      "C:/Workspace/.calisma/calisan2/sistem": "C:/Workspace/sistem/.git",
      "C:/Workspace/projeler/robot-projesi": "C:/Workspace/projeler/robot-projesi/.git",
    };
    const l = singleRepos(
      [
        { ad: "sistem", yol: "C:/Workspace/.calisma/calisan2/sistem" },
        { ad: "workspace", yol: String.raw`C:\Workspace\sistem` },
        { ad: "robot-projesi", yol: "C:/Workspace/projeler/robot-projesi" },
      ],
      (y) => common[y] ?? "",
    );
    expect(l.map((d) => d.ad)).toEqual(["sistem", "robot-projesi"]);
  });
});

describe("sohbetten düzeltme", () => {
  const t = (role: string, topic: string, h: number): Delivery => ({
    depo: "sistem",
    dal: `${role}/${topic}`,
    rol: role,
    konu: topic,
    zaman: hour(h),
  });
  const deliveries = [t("calisan1", "a", 5), t("calisan2", "b", 4), t("calisan3", "c", 20)];
  const roles = ["calisan1", "calisan2", "calisan3"];

  it("düzeltme isteğini son teslime, rol anılıyorsa o rolünkine bağlar", () => {
    const m = chatCorrections(
      [
        { zaman: hour(3), metin: "Bu olmamış, butonlar kaymış." }, // son teslim: calisan2/b
        { zaman: hour(3), metin: "@calisan1 hâlâ çalışmıyor" }, // anılan rol: calisan1/a
        { zaman: hour(3), metin: "Teşekkürler, güzel olmuş." }, // düzeltme değil
        { zaman: hour(10), metin: "yine yanlış" }, // 3 saat içinde teslim yok (c 10 sa önce)
      ],
      deliveries,
      roles,
    );
    expect(Object.fromEntries(m)).toEqual({ "sistem\tcalisan2/b": 1, "sistem\tcalisan1/a": 1 });
  });

  it("eski uzman adı (@yazilim2) yeni çalışana bağlanır; yazilim, yazilim2 ile karışmaz", () => {
    const m = chatCorrections(
      [{ zaman: hour(3), metin: "@yazilim2 düzelt" }],
      deliveries,
      roles,
    );
    expect([...m.keys()]).toEqual(["sistem\tcalisan2/b"]);
    const y = chatCorrections([{ zaman: hour(3), metin: "yazilim düzelt" }], deliveries, roles);
    expect([...y.keys()]).toEqual(["sistem\tcalisan1/a"]);
  });

  it("sohbet düzeltmesi ilk seferde kabul oranını düşürür", () => {
    const k = computeScorecard({
      roller: ["calisan2"],
      teslimler: deliveries,
      acilis: new Map(),
      sohbetDuzeltme: new Map([["sistem\tcalisan2/b", 2]]),
      simdi: now,
    });
    expect(k[0]).toMatchObject({ tamamlanan: 1, duzeltme: 2, ilkSeferdeKabul: 0 });
  });
});

describe("düzeltme isteği tanıma", () => {
  it('olumsuz geri bildirimi yakalar, sıradan "yine/hala"yı saymaz', () => {
    const yes = [
      "Heyjarvis komutu iyi çalışmıyor",
      "chat kısmı yarım hala",
      "bu olmamış",
      "yine yanlış",
      "hâlâ açık duruyor",
    ];
    const no = [
      "test etmek lazım yine",
      "sonra geliştirilir yine",
      "teşekkürler, güzel olmuş",
      "yarım saat sonra bak",
    ];
    for (const m of yes) expect(CORRECTION.test(m), m).toBe(true);
    for (const m of no) expect(CORRECTION.test(m), m).toBe(false);
  });
});
