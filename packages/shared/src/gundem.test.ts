import { describe, expect, it } from "vitest";
import {
  WEIGHT_LOWER,
  WEIGHT_UPPER,
  emptyCorrection,
  ledgerExtract,
  ledgerResolve,
  ledgerAdd,
  correctionResolve,
  signalSummaryResolve,
  summaryTraceResolve,
  topicSimilarity,
  isTopicHidden,
  topicSimplify,
  textIdentity,
  focusSentence,
  focusFix,
  focusCompute,
  focusScore,
  focusFreeRelease,
  summaryDecision,
  fingerTrace,
  type TopicRecord,
  type FocusSignalSummary,
  type FocusSignal,
  type SummaryTrace,
} from "./gundem";

const NOW = new Date("2026-11-24T12:00:00Z");
const hourBefore = (s: number) => new Date(NOW.getTime() - s * 3600_000).toISOString();
const NAMES = new Map([
  ["robot-projesi", "Sample Robotics"],
  ["workspace", "Workspace"],
  ["video-projesi", "Video Studio"],
]);

describe("konu defteri", () => {
  const closed = (text: string, kind: TopicRecord["kind"] = "not"): TopicRecord => ({
    identity: textIdentity(kind, text),
    kind: kind,
    status: "kapandi",
    text: text,
    source: "Sample Robotics",
    time: hourBefore(1),
  });

  it("aynı konunun farklı cümlesi eşleşir, başka konu eşleşmez", () => {
    const a = "Motor sürücü testini basıp denemeniz bekleniyor";
    expect(topicSimilarity(a, "Motor sürücüsü testini denemeniz gerekiyor")).toBeGreaterThanOrEqual(
      0.6,
    );
    expect(topicSimilarity(a, "Site ana sayfa metnini onaylamanız bekleniyor")).toBeLessThan(0.3);
  });

  it("kapanan konu yeniden gelmez; tür ayrıdır", () => {
    const ledger = [closed("Motor sürücü testini basıp denemeniz bekleniyor")];
    expect(
      isTopicHidden(ledger, { kind: "not", text: "Motor sürücüsü testini denemeniz gerekiyor" }),
    ).toBe(true);
    expect(isTopicHidden(ledger, { kind: "not", text: "Logo rengini seçmeniz bekleniyor" })).toBe(
      false,
    );
    // Aynı cümle öneri olarak ayrı konudur.
    expect(
      isTopicHidden(ledger, {
        kind: "oneri",
        text: "Motor sürücü testini basıp denemeniz bekleniyor",
      }),
    ).toBe(false);
  });

  it("onay kartı yalnız kesin kimlikle eşleşir", () => {
    const ledger: TopicRecord[] = [
      { ...closed("Ana sayfa tasarımı", "onay"), identity: "onay:12" },
    ];
    expect(
      isTopicHidden(ledger, { kind: "onay", text: "Ana sayfa tasarımı", identity: "onay:12" }),
    ).toBe(true);
    expect(
      isTopicHidden(ledger, { kind: "onay", text: "Ana sayfa tasarımı", identity: "onay:13" }),
    ).toBe(false);
  });

  it("erteleme süresi dolunca konu geri gelir; geri al kaydı siler", () => {
    const e: TopicRecord = {
      ...closed("Logo rengini seçmeniz bekleniyor"),
      status: "ertelendi",
      end: new Date(NOW.getTime() + 3600_000).toISOString(),
    };
    const raw = JSON.stringify(ledgerAdd([], e));
    expect(ledgerResolve(raw, NOW)).toHaveLength(1);
    expect(ledgerResolve(raw, new Date(NOW.getTime() + 2 * 3600_000))).toEqual([]);
    expect(ledgerExtract(ledgerResolve(raw, NOW), e.identity)).toEqual([]);
    expect(ledgerResolve("bozuk", NOW)).toEqual([]);
  });

  it("aynı kimlik ikinci kez eklenince yerine yazılır", () => {
    const k = closed("Logo rengini seçmeniz bekleniyor");
    expect(ledgerAdd(ledgerAdd([], k), { ...k, time: hourBefore(0) })).toHaveLength(1);
  });
});

describe("odak çıkarımı", () => {
  const s = (
    project: string,
    kind: FocusSignal["kind"],
    hour: number,
    title?: string,
  ): FocusSignal => ({
    project: project,
    kind: kind,
    time: hourBefore(hour),
    ...(title ? { title: title } : {}),
  });
  const summary = (signals: FocusSignal[]): FocusSignalSummary => ({
    time: NOW.toISOString(),
    candidates: focusScore(signals, NAMES, NOW),
    projects: [...NAMES].map(([project, name]) => ({ project, name })),
  });

  it("yeni sinyal eskisinden ağır basar; konu iş defterinden gelir", () => {
    const o = summary([
      s("workspace", "sohbet", 40),
      s("workspace", "sohbet", 41),
      s("workspace", "sohbet", 42),
      s("robot-projesi", "sohbet", 1),
      s("robot-projesi", "is", 2, "site ana sayfa"),
      s("robot-projesi", "onay", 3, "Kart başlığı"),
    ]);
    const focus = focusCompute(o, emptyCorrection(), NAMES, NOW);
    expect(focus).toMatchObject({
      project: "robot-projesi",
      name: "Sample Robotics",
      topic: "site ana sayfa",
      source: "cikarim",
    });
    expect(focus.others.map((d) => d.project)).toEqual(["workspace", "video-projesi"]);
  });

  it("commit yağmuru Ali'nin kendi mesajını geçemez", () => {
    const commits = Array.from({ length: 30 }, (_, i) => s("video-projesi", "commit", 1 + i * 0.01));
    const o = summary([...commits, s("workspace", "sohbet", 1), s("workspace", "sohbet", 2)]);
    expect(focusCompute(o, emptyCorrection(), NAMES, NOW).project).toBe("workspace");
  });

  it("sinyal yoksa ya da çok eskiyse odak belirsizdir", () => {
    expect(focusCompute(null, emptyCorrection(), NAMES, NOW).project).toBeNull();
    const o = summary([s("workspace", "commit", 60), s("workspace", "sohbet", 100)]);
    const focus = focusCompute(o, emptyCorrection(), NAMES, NOW);
    expect(focus.project).toBeNull();
    expect(focusSentence(focus)).toBe("Şu an belirgin bir odağınız yok.");
  });

  it("bilinmeyen proje ve gelecekteki sinyal sayılmaz", () => {
    expect(focusScore([s("yok", "sohbet", 1), s("workspace", "sohbet", -5)], NAMES, NOW)).toEqual(
      [],
    );
  });

  it("düzeltme: tek tıkla sabitlenir, öğrenilir ve sinyaller kayınca kendiliğinden bırakılır", () => {
    const signals = [
      s("workspace", "sohbet", 1),
      s("workspace", "sohbet", 2),
      s("robot-projesi", "is", 3, "pcb"),
    ];
    const o = summary(signals);
    expect(focusCompute(o, emptyCorrection(), NAMES, NOW).project).toBe("workspace");

    // Ali: "hayır, Sample Robotics".
    const d = focusFix(emptyCorrection(), "robot-projesi", "workspace", NOW);
    expect(d.weight).toEqual({ "robot-projesi": 1.25, workspace: 0.85 });
    expect(focusCompute(o, d, NAMES, NOW)).toMatchObject({
      project: "robot-projesi",
      topic: "pcb",
      source: "duzeltme",
    });

    // 11 saat sonra, Workspace'e yeni mesaj gelse de sabit geçerli.
    const t11 = new Date(NOW.getTime() + 11 * 3600_000);
    expect(focusCompute(o, d, NAMES, t11).project).toBe("robot-projesi");

    // 3 gün sonra Ali hep Workspace'e yazıyor: odak kendiliğinden Workspace'e döner.
    const t3g = new Date(NOW.getTime() + 72 * 3600_000);
    const newValue: FocusSignalSummary = {
      ...o,
      candidates: focusScore(
        Array.from({ length: 8 }, (_, i) => ({
          project: "workspace",
          kind: "sohbet" as const,
          time: new Date(t3g.getTime() - (i + 1) * 1800_000).toISOString(),
        })),
        NAMES,
        t3g,
      ),
    };
    expect(focusCompute(newValue, d, NAMES, t3g)).toMatchObject({
      project: "workspace",
      source: "cikarim",
    });
  });

  it("öğrenme: aynı yanlış tekrarlandıkça yanlış proje zayıflar; ağırlık sınırlıdır", () => {
    let d = emptyCorrection();
    for (let i = 0; i < 12; i++) d = focusFix(d, "robot-projesi", "workspace", NOW);
    expect(d.weight["robot-projesi"]).toBe(WEIGHT_UPPER);
    expect(d.weight.workspace).toBe(WEIGHT_LOWER);
    // Sabit kalksa da öğrenilen ağırlık sonucu değiştirir: ham puanda Workspace öndeyken Sample Robotics seçilir.
    const o = summary([
      s("workspace", "sohbet", 1),
      s("workspace", "is", 1),
      s("robot-projesi", "sohbet", 1),
    ]);
    expect(focusCompute(o, emptyCorrection(), NAMES, NOW).project).toBe("workspace");
    expect(focusCompute(o, focusFreeRelease(d), NAMES, NOW).project).toBe("robot-projesi");
  });

  it('"belirli bir odak yok" seçilebilir; aynı projeyi doğrulamak ağırlığı değiştirmez', () => {
    const o = summary([s("workspace", "sohbet", 1)]);
    const d = focusFix(emptyCorrection(), null, "workspace", NOW);
    expect(focusCompute(o, d, NAMES, NOW)).toMatchObject({ project: null, source: "duzeltme" });
    expect(focusFix(emptyCorrection(), "workspace", "workspace", NOW).weight).toEqual({});
  });

  it("bozuk düzeltme kaydı boş sayılır, ağırlık sınıra çekilir", () => {
    expect(correctionResolve("{")).toEqual(emptyCorrection());
    expect(correctionResolve(JSON.stringify({ sabit: null, agirlik: { a: 99, b: "x" } }))).toEqual({
      pinned: null,
      weight: { a: WEIGHT_UPPER },
    });
  });

  it("cümle kısa ve sade: yol, kod, numara ve işaret içermez", () => {
    expect(topicSimplify("[workspace] `apps/web/src/page.tsx` bilgi merkezi #66 a1b2c3d4")).toBe(
      "bilgi merkezi",
    );
    expect(topicSimplify("C:\\Workspace\\veri\\x.md dosyasını düzelt")).toBe("dosyasını düzelt");
    const sentence = focusSentence({
      project: "robot-projesi",
      name: "Sample Robotics",
      topic: topicSimplify("site ana sayfa (apps/site/index.tsx) #12"),
      source: "cikarim",
      others: [],
    });
    expect(sentence).toBe("Şu an Sample Robotics üzerinde çalışıyorsunuz: site ana sayfa.");
    expect(sentence).not.toMatch(/[\\/`#]/);
  });
});

describe("özet kararı", () => {
  const trace = (o: Partial<SummaryTrace> = {}): SummaryTrace => ({
    date: "2026-11-23",
    trace: "aaaa",
    count: 1,
    time: "2026-11-23T09:00:00Z",
    focus: "workspace",
    finished: 2,
    ...o,
  });
  const g = (o: object = {}) => ({
    date: "2026-11-24",
    trace: "bbbb",
    focus: "workspace",
    finished: 2,
    zamaniGeldi: true,
    ...o,
  });

  it("ilk özet ve değişen girdi: yaz; saat gelmediyse bekle", () => {
    expect(summaryDecision(null, g(), NOW)).toBe("yaz");
    expect(summaryDecision(trace(), g(), NOW)).toBe("yaz");
    expect(summaryDecision(trace(), g({ zamaniGeldi: false }), NOW)).toBe("bekle");
  });

  it("girdi dünküyle aynıysa model çağrılmaz; gün içinde değişirse yazılır", () => {
    expect(summaryDecision(trace(), g({ trace: "aaaa" }), NOW)).toBe("degisiklik-yok");
    const marked = trace({ noChange: "2026-11-24" });
    expect(summaryDecision(marked, g({ trace: "aaaa" }), NOW)).toBe("bekle");
    expect(summaryDecision(marked, g({ trace: "cccc" }), NOW)).toBe("yaz");
  });

  it("gün içi tazeleme: odak değişince ya da çok iş bitince, aralık dolduysa, günde en çok 2", () => {
    const today = trace({ date: "2026-11-24", time: "2026-11-24T06:00:00Z" });
    expect(summaryDecision(today, g({ focus: "robot-projesi" }), NOW)).toBe("tazele");
    expect(summaryDecision(today, g({ finished: 7 }), NOW)).toBe("tazele");
    expect(summaryDecision(today, g({ finished: 4 }), NOW)).toBe("bekle");
    // Aralık dolmadı.
    expect(
      summaryDecision(
        trace({ date: "2026-11-24", time: "2026-11-24T10:00:00Z" }),
        g({ focus: "robot-projesi" }),
        NOW,
      ),
    ).toBe("bekle");
    // Sınır doldu.
    expect(summaryDecision({ ...today, count: 2 }, g({ focus: "robot-projesi" }), NOW)).toBe("bekle");
    // Girdi aynı.
    expect(summaryDecision(today, g({ trace: "aaaa", odak: "robot-projesi" }), NOW)).toBe("bekle");
  });

  it("parmak izi kararlı ve sıraya duyarlı", () => {
    expect(fingerTrace(["a", "b"])).toBe(fingerTrace(["a", "b"]));
    expect(fingerTrace(["a", "b"])).not.toBe(fingerTrace(["b", "a"]));
    expect(fingerTrace(["ab"])).not.toBe(fingerTrace(["a", "b"]));
    expect(fingerTrace([])).toHaveLength(16);
  });
});

describe("eski (Türkçe) alan adlı kayıtlar", () => {
  it("konu defteri, odak sinyali, düzeltme ve iz yeni adlarla okunur", () => {
    const ledger = ledgerResolve(
      JSON.stringify([
        {
          kimlik: "not:x",
          tur: "not",
          durum: "ertelendi",
          metin: "m",
          kaynak: "k",
          zaman: "2026-11-24T00:00:00Z",
          bitis: "2026-12-30T00:00:00Z",
        },
      ]),
      NOW,
    );
    expect(ledger).toEqual([
      {
        identity: "not:x",
        kind: "not",
        status: "ertelendi",
        text: "m",
        source: "k",
        time: "2026-11-24T00:00:00Z",
        end: "2026-12-30T00:00:00Z",
      },
    ]);
    expect(
      signalSummaryResolve(
        JSON.stringify({
          zaman: "t",
          adaylar: [{ proje: "a", ad: "A", puan: 2, konu: null }],
          projeler: [{ proje: "a", ad: "A" }],
        }),
      ),
    ).toEqual({
      time: "t",
      candidates: [{ project: "a", name: "A", score: 2, topic: null }],
      projects: [{ project: "a", name: "A" }],
    });
    expect(
      correctionResolve(
        JSON.stringify({ sabit: { proje: "a", zaman: "t" }, agirlik: { a: 1.25 } }),
      ),
    ).toEqual({ pinned: { project: "a", time: "t" }, weight: { a: 1.25 } });
    expect(
      summaryTraceResolve(
        JSON.stringify({
          tarih: "2026-11-24",
          iz: "x",
          sayi: 1,
          zaman: "t",
          odak: "a",
          biten: 3,
          degisiklikYok: "d",
        }),
      ),
    ).toEqual({
      date: "2026-11-24",
      trace: "x",
      count: 1,
      time: "t",
      focus: "a",
      finished: 3,
      noChange: "d",
    });
  });
});
