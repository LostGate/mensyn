// Çalışanın sorusu koordinatöre (2026-12-07): oturum kaydından yönlendirme (koordinatörün işi →
// koordinatör, kullanıcının doğrudan işi → kullanıcı), aynı turda teslim/soru gittiyse kapanış metni
// soru sayılmaz (Bolt #210), AskUserQuestion yolu, kullanıcının kart listesi, farkındalık bildirimi
// ve `team answer` cevap gövdesi.
import { describe, expect, it } from "vitest";
import { pendingGather, type TeamActivity, type TeamPending } from "@workspace/db";
import { sessionSummary, memberAction } from "./activity";
import { Awareness, type MemberInput } from "./awareness";
import { answerBody, questionKey, questionNotice } from "./worker-question";

const T0 = Date.parse("2026-12-07T11:30:00.000Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const j = (o: object) => JSON.stringify(o);
const prompt = (s: number, content: string, isMeta = false) =>
  j({ type: "user", timestamp: at(s), ...(isMeta ? { isMeta } : {}), message: { content } });
const fromCoordinator = (s: number, text: string, name = "koordinator") =>
  prompt(
    s,
    `Another Claude session sent a message:\n<cross-session-message from="uds:\\\\.\\pipe\\LOCAL\\cc-msg-1" from-name="${name}" from-mode="prompting">\n${text}\n</cross-session-message>`,
    true,
  );
const reply = (s: number, id: string, text: string, tools: object[] = []) =>
  j({
    type: "assistant",
    timestamp: at(s),
    message: { id, content: [...tools, { type: "text", text }], stop_reason: "end_turn" },
  });
const toolCall = (s: number, id: string, name: string, input: object) =>
  j({
    type: "assistant",
    timestamp: at(s),
    message: {
      id: `m-${id}`,
      content: [{ type: "tool_use", id, name, input }],
      stop_reason: "tool_use",
    },
  });
const toolResult = (s: number, id: string) =>
  j({
    type: "user",
    timestamp: at(s),
    message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
  });
const turnEnd = (s: number) =>
  j({ type: "system", subtype: "turn_duration", timestamp: at(s), durationMs: 1 });

const QUESTION = "Taslak hazır.\n\nBaşlığı İngilizce mi bırakayım, Türkçe mi yapayım?";
const status = { open: true, approvalTime: null };
const now = T0 + 120_000;

describe("yönlendirme: kim sordu, soru kime", () => {
  it("koordinatörün verdiği işte düz metin soru koordinatöre gider", () => {
    const s = sessionSummary([
      fromCoordinator(0, "[workspace] işi yap"),
      reply(5, "m1", QUESTION),
      turnEnd(5),
    ]);
    expect(s.promptFrom).toBe("koordinator");
    expect(memberAction(s, status, now)).toEqual({
      kind: "cevap",
      time: at(5),
      pending: { kind: "soru", text: QUESTION },
      routedTo: "koordinator",
    });
  });

  it("proje koordinatörü: soru o oturuma gider", () => {
    const s = sessionSummary([
      fromCoordinator(0, "[robot-projesi] işi yap", "koordinator-robot-projesi"),
      reply(5, "m1", QUESTION),
      turnEnd(5),
    ]);
    expect(memberAction(s, status, now)?.routedTo).toBe("koordinator-robot-projesi");
  });

  it("kullanıcı terminale kendisi yazdıysa soru eskisi gibi kullanıcıya", () => {
    const s = sessionSummary([
      fromCoordinator(0, "[workspace] işi yap"),
      reply(5, "m1", "Bitti."),
      turnEnd(5),
      prompt(30, "başlığı da değiştir"),
      reply(40, "m2", QUESTION),
      turnEnd(40),
    ]);
    expect(s.promptFrom).toBe("user");
    const e = memberAction(s, status, now);
    expect(e?.kind).toBe("cevap");
    expect(e?.routedTo).toBeUndefined();
  });

  it("sistem bildirimi (arka plan işi bitti) son istemin sahibini değiştirmez", () => {
    const s = sessionSummary([
      fromCoordinator(0, "[workspace] işi yap"),
      prompt(
        20,
        "<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>",
      ),
      reply(25, "m1", QUESTION),
      turnEnd(25),
    ]);
    expect(memberAction(s, status, now)?.routedTo).toBe("koordinator");
  });

  it("AskUserQuestion: koordinatörün işinde soru kartı da koordinatöre", () => {
    const input = {
      questions: [
        {
          question: "Hangi renk?",
          header: "Renk",
          multiSelect: false,
          options: [{ label: "Koyu" }, { label: "Açık" }],
        },
      ],
    };
    const s = sessionSummary([
      fromCoordinator(0, "[workspace] işi yap"),
      toolCall(5, "t1", "AskUserQuestion", input),
    ]);
    const e = memberAction(s, status, T0 + 6_000);
    expect(e?.kind).toBe("cevap");
    expect(e?.pending?.kind).toBe("anket");
    expect(e?.routedTo).toBe("koordinator");
    // Kullanıcının doğrudan işinde kart kullanıcıya.
    const own = sessionSummary([prompt(0, "işi yap"), toolCall(5, "t1", "AskUserQuestion", input)]);
    expect(memberAction(own, status, T0 + 6_000)?.routedTo).toBeUndefined();
  });
});

describe("yanlış alarm: aynı turda koordinatöre teslim/soru gittiyse kapanış metni soru değil", () => {
  const CLOSING =
    "Taslakları bitirdim.\n\nDal main üzerine güncellendi ama birleştirilmedi; metin işi olduğu için sizin onayınızı bekliyor.";

  it("task submit + SendMessage koordinatöre (Bolt #210)", () => {
    const s = sessionSummary([
      fromCoordinator(0, "[workspace] [#210] işi yap"),
      toolCall(10, "b1", "Bash", { command: 'cd x && task submit "Done: …"' }),
      toolResult(11, "b1"),
      toolCall(12, "s1", "SendMessage", {
        to: "koordinator",
        message: "[workspace] [#210] Done: …",
      }),
      toolResult(13, "s1"),
      reply(15, "m1", CLOSING),
      turnEnd(15),
    ]);
    expect(s.sonSoru).toBeUndefined();
    expect(memberAction(s, status, now)).toBeUndefined();
  });

  it("koordinatöre adresle (uds) gönderilen soru da sayılır", () => {
    const s = sessionSummary([
      fromCoordinator(0, "[workspace] işi yap"),
      toolCall(12, "s1", "SendMessage", {
        to: "uds:\\\\.\\pipe\\LOCAL\\cc-msg-1",
        message: "soru",
      }),
      toolResult(13, "s1"),
      reply(15, "m1", CLOSING),
      turnEnd(15),
    ]);
    expect(s.sonSoru).toBeUndefined();
  });

  it("önceki turdaki teslim sonraki turun sorusunu gizlemez", () => {
    const s = sessionSummary([
      fromCoordinator(0, "[workspace] işi yap"),
      toolCall(10, "b1", "Bash", { command: "task submit x" }),
      toolResult(11, "b1"),
      reply(15, "m1", "Teslim ettim."),
      turnEnd(15),
      fromCoordinator(30, "[workspace] [continue] başlığı düzelt"),
      reply(40, "m2", QUESTION),
      turnEnd(40),
    ]);
    expect(s.sonSoru?.text).toBe(QUESTION);
  });
});

describe("kullanıcının kart listesi", () => {
  const activity = (routedTo?: string): TeamActivity =>
    ({
      updated: at(0),
      members: {
        calisan5: {
          open: true,
          running: false,
          action: {
            kind: "cevap",
            time: at(5),
            pending: { kind: "soru", text: QUESTION },
            ...(routedTo ? { routedTo } : {}),
          },
        },
      },
    }) as unknown as TeamActivity;
  const gather = (e: TeamActivity) =>
    pendingGather({ ekip: e, koordinatorSorulari: [], kartlar: [], projeler: [] });

  it("koordinatöre yönlenen soru kart açmaz (bildirim de bu listeden)", () => {
    expect(gather(activity("koordinator"))).toEqual([]);
  });
  it("kullanıcıya yönelik soru kart açar", () => {
    expect(gather(activity()).map((b) => b.kind)).toEqual(["soru"]);
  });
});

describe("koordinatöre bildirim (farkındalık)", () => {
  const member = (o: Partial<MemberInput>): MemberInput => ({
    id: "calisan5",
    label: "Bolt",
    open: true,
    busy: false,
    onay: false,
    lastOutputAt: T0,
    ...o,
  });
  const pending: TeamPending = { kind: "soru", text: QUESTION };
  const question = {
    routedTo: "koordinator-workspace",
    key: questionKey({ time: at(5), pending }),
    pending,
  };
  const ledger = [{ role: "calisan5", status: "calisiyor", updatedAt: T0, no: 210, givenAt: T0 }];

  it("hemen, işi veren oturuma, görev numarası ve soru metniyle; aynı soru bir kez", () => {
    const f = new Awareness();
    const tick = (t: number, u: MemberInput) =>
      f.tick({
        now: t,
        uyeler: [u],
        assignments: [],
        memberMessages: [],
        guncelleme: null,
        uyarilar: [],
        ledger,
      });
    tick(T0, member({ busy: true }));
    const events = tick(T0 + 5_000, member({ cevap: true, question }));
    expect(events.map((o) => [o.tur, o.target, o.acil, o.hemen])).toEqual([
      ["calisan_sorusu", ["workspace"], true, true],
    ]);
    expect(events[0]!.metin).toContain("Bolt (calisan5) [#210]");
    expect(events[0]!.metin).toContain("İngilizce mi bırakayım");
    expect(events[0]!.metin).toContain("SendMessage");
    // Aynı soru tekrar bildirilmez; 3 dk sonra kullanıcıya yönelik "cevap bekliyor" da düşmez.
    expect(tick(T0 + 10_000, member({ cevap: true, question }))).toEqual([]);
    expect(tick(T0 + 5 * 60_000, member({ cevap: true, question }))).toEqual([]);
  });

  it("ekrandaki soru kartı: seçenekler ve `team answer` yolu metinde", () => {
    const card: TeamPending = {
      kind: "ekran-anket",
      tabs: [],
      question: {
        text: "Hangi renk?",
        title: "Renk",
        multi: false,
        otherNo: 3,
        options: [
          { no: 1, label: "Koyu", description: "" },
          { no: 2, label: "Açık", description: "daha okunur" },
        ],
      },
    };
    const text = questionNotice({ id: "calisan5", label: "Bolt", pending: card, user: "Yönetici" });
    expect(text).toContain("> Hangi renk?");
    expect(text).toContain(">   2. Açık — daha okunur");
    expect(text).toContain("`team answer calisan5 <option no | free text>`");
  });
});

describe("team answer: cevap gövdesi", () => {
  const card: TeamPending = {
    kind: "ekran-anket",
    tabs: [],
    question: { text: "Hangi renk?", title: "Renk", multi: false, otherNo: 3, options: [] },
  };
  it("ekrandaki kart: numara, serbest metin, atla, gözden geçirmede gönder", () => {
    expect(answerBody(card, ["2"])).toEqual({
      kind: "ekran-anket",
      question: "Hangi renk?",
      answer: { action: "sec", choice: [2] },
    });
    expect(answerBody(card, ["koyu", "lacivert"])).toEqual({
      kind: "ekran-anket",
      question: "Hangi renk?",
      answer: { action: "sec", choice: [], other: "koyu lacivert" },
    });
    expect(answerBody(card, ["skip"]).kind).toBe("ekran-anket");
    expect(answerBody({ ...card, question: null }, ["submit"])).toEqual({
      kind: "ekran-anket",
      question: null,
      answer: { action: "gonder" },
    });
    expect(() => answerBody({ ...card, question: null }, ["2"])).toThrow(/review/);
  });
  it("araç girdisinden kart: soru başına bir cevap, numaralar 1'den", () => {
    const q = {
      question: "?",
      title: "",
      options: [
        { label: "A", description: "" },
        { label: "B", description: "" },
      ],
      multi: false,
    };
    expect(answerBody({ kind: "anket", questions: [q] }, ["2"])).toEqual({
      kind: "anket",
      answers: [{ selected: [1] }],
    });
    expect(answerBody({ kind: "anket", questions: [q, q] }, ["1", "kendi metnim"])).toEqual({
      kind: "anket",
      answers: [{ selected: [0] }, { selected: [], other: "kendi metnim" }],
    });
    expect(() => answerBody({ kind: "anket", questions: [q, q] }, ["1"])).toThrow(/2 questions/);
  });
  it("düz metin soru SendMessage ile cevaplanır", () => {
    expect(() => answerBody({ kind: "soru", text: "?" }, ["evet"])).toThrow(/SendMessage/);
  });
});
