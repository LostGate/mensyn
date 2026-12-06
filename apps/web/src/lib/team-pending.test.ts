import type { MeetingPending } from "@workspace/db";
import { describe, expect, it } from "vitest";
import { permissionLabel } from "@/components/meeting/pending-card";
import { permissionKeys } from "./meeting-answer";
import {
  surveyStep,
  surveyBody,
  pendingButtonText,
  teamPending,
  screenMultiBody,
  cardIdentity,
  pendingOfRole,
  type TeamPending,
  cardOptions,
  shortWaiting,
  windowTitle,
} from "./team-pending";

const common = {
  anahtar: "k",
  time: "2026-11-16T10:00:00.000Z",
  sender: { id: "calisan5", name: "Bolt" },
  project: null,
  summary: "Komut: ffmpeg",
};
const permission = {
  ...common,
  kind: "izin",
  role: "calisan5",
  istem: {
    kind: "izin",
    title: "Bash command",
    body: ["ffmpeg"],
    question: "Do you want to proceed?",
    options: [
      { no: 1, text: "Yes" },
      { no: 2, text: "Yes, and don't ask again for ffmpeg commands" },
      { no: 3, text: "No, and tell Claude what to do differently" },
    ],
  },
} as unknown as MeetingPending;

describe("ekip bekleyenleri", () => {
  it("izin: kartta yalnız tek seferlik İzin ver ve Reddet, paneldeki numarayla", () => {
    const [b] = teamPending([permission]);
    const s = cardOptions(b!, permissionLabel);
    expect(s.map((x) => [x.label, x.kind])).toEqual([
      ["İzin ver", "evet"],
      ["Reddet", "ret"],
    ]);
    // Paneldeki "İzin ver" ile aynı gövde (aynı /api/meeting/answer çağrısı).
    expect(s[0]!.body).toEqual({ kind: "izin", role: "calisan5", time: common.time, choice: 1 });
    expect(s[1]!.body).toEqual({ kind: "izin", role: "calisan5", time: common.time, choice: 3 });
    // Kalıcı izin ("bir daha sorma", "bu oturumda hep") kartta hiç yok.
    expect(
      s.some((x) => /hep|sorma|always|don.t ask/i.test(`${x.label} ${x.description ?? ""}`)),
    ).toBe(false);
  });

  it("izin: 'Yes' seçeneği hangi numaradaysa o gider; yalnız gösterilen istek (zaman) onaylanır", () => {
    const order = {
      ...permission,
      time: "2026-11-16T10:05:00.000Z",
      istem: {
        ...(permission as { istem: object }).istem,
        options: [
          { no: 1, text: "Yes, allow all edits during this session" },
          { no: 2, text: "Yes" },
          { no: 3, text: "No" },
        ],
      },
    } as unknown as MeetingPending;
    const s = cardOptions(teamPending([order])[0]!, permissionLabel);
    expect(s.map((x) => x.label)).toEqual(["İzin ver", "Reddet"]);
    expect(s[0]!.body).toEqual({
      kind: "izin",
      role: "calisan5",
      time: "2026-11-16T10:05:00.000Z",
      choice: 2,
    });
  });

  it("izin: istem okunamadıysa ya da tek seferlik Yes yoksa düğme yok (tek başına Reddet kalmaz)", () => {
    const unread = { ...permission, istem: null } as unknown as MeetingPending;
    expect(cardOptions(teamPending([unread])[0]!, permissionLabel)).toEqual([]);
    // İstem değil, başka bir seçim ekranı ("Yes, try it"): İzin ver çıkarılamaz, kart terminale yollar.
    const other = {
      ...permission,
      istem: {
        ...(permission as { istem: object }).istem,
        options: [
          { no: 1, text: "Yes, try it" },
          { no: 2, text: "Not now" },
        ],
      },
    } as unknown as MeetingPending;
    expect(cardOptions(teamPending([other])[0]!, permissionLabel)).toEqual([]);
  });

  it("izin: 2.1.334 isteminin dört seçeneğinden kartta İzin ver ve Reddet birlikte çıkar", () => {
    const newValue = {
      ...permission,
      istem: {
        ...(permission as { istem: object }).istem,
        options: [
          { no: 1, text: "Yes" },
          { no: 2, text: "Yes, and always allow access to C:\\x from this project" },
          {
            no: 3,
            text: "Yes, and switch to auto mode · auto mode handles these prompts for you",
          },
          { no: 4, text: "No" },
        ],
      },
    } as unknown as MeetingPending;
    const s = cardOptions(teamPending([newValue])[0]!, permissionLabel);
    expect(s.map((x) => [x.label, (x.body as { choice: unknown }).choice])).toEqual([
      ["İzin ver", 1],
      ["Reddet", 4],
    ]);
  });

  it("anket kartta adım adım: her sorunun seçenekleri, sonunda paneldekiyle aynı gövde", () => {
    const question = (s: string, multi = false) => ({
      question: s,
      title: s,
      multi: multi,
      options: [
        { label: "A", description: "" },
        { label: "B", description: "" },
        { label: "C", description: "" },
        { label: "D", description: "" },
      ],
    });
    const survey = {
      ...common,
      kind: "anket",
      role: "calisan6",
      questions: [question("Renk?"), question("Hangileri?", true)],
    } as unknown as MeetingPending;
    const [b] = teamPending([survey]);
    if (b?.kind !== "anket") throw new Error("anket bekleniyordu");
    // Anket düğmeleri kartSecenekleri'nden değil, adımdan gelir.
    expect(cardOptions(b, permissionLabel)).toEqual([]);
    expect(surveyStep(b, 0)).toMatchObject({ no: 1, total: 2, question: { question: "Renk?" } });
    expect(surveyStep(b, 1)).toMatchObject({ no: 2, question: { multi: true } });
    expect(surveyStep(b, 2)).toBeNull();
    expect(surveyBody(b, [{ selected: [1] }, { selected: [0, 3] }])).toEqual({
      kind: "anket",
      role: "calisan6",
      time: common.time,
      answers: [{ selected: [1] }, { selected: [0, 3] }],
    });
  });

  it("ekran anketi: tek seçimde seçenek no'su, gözden geçirmede Gönder/Atla, çokluda istenen küme", () => {
    const card = {
      kind: "ekran-anket",
      tabs: [],
      question: {
        text: "Hangi yön?",
        title: "Yön",
        multi: false,
        otherNo: 4,
        options: [
          { no: 1, label: "Sade", description: "az renk" },
          { no: 2, label: "Canlı", description: "" },
        ],
      },
    };
    const screen = {
      ...common,
      anahtar: "anket:calisan3:z",
      kind: "ekran-anket",
      role: "calisan3",
      kart: card,
    } as unknown as MeetingPending;
    const [b] = teamPending([screen]);
    const s = cardOptions(b!, permissionLabel);
    expect(s.map((x) => x.label)).toEqual(["Sade", "Canlı"]);
    expect(s[1]!.body).toEqual({
      kind: "ekran-anket",
      role: "calisan3",
      time: common.time,
      question: "Hangi yön?",
      answer: { action: "sec", choice: [2] },
    });
    // Sıradaki soru gelince kart yeni bekleyen sayılır (düğmeler yeniden belirir).
    const next = { ...screen, kart: { ...card, question: { ...card.question, text: "Boyut?" } } };
    expect(cardIdentity(b!)).not.toBe(cardIdentity(teamPending([next as never])[0]!));

    const review = { ...screen, kart: { ...card, question: null } } as unknown as MeetingPending;
    const g = cardOptions(teamPending([review])[0]!, permissionLabel);
    expect(g.map((x) => [x.label, (x.body as { answer: object }).answer])).toEqual([
      ["Cevapları gönder", { action: "gonder" }],
      ["Atla", { action: "atla" }],
    ]);

    const multi = {
      ...screen,
      kart: { ...card, question: { ...card.question, multi: true } },
    } as unknown as MeetingPending;
    const [c] = teamPending([multi]);
    if (c?.kind !== "ekran-anket") throw new Error("ekran anketi bekleniyordu");
    expect(cardOptions(c, permissionLabel)).toEqual([]);
    expect(screenMultiBody(c, [2, 1])).toMatchObject({ answer: { action: "sec", choice: [1, 2] } });
  });

  it("çalışanın onay kartı kendi kartına bağlanır; koordinatörün onay kartı ve izni değil", () => {
    const card = {
      ...common,
      anahtar: "onay:k1",
      kind: "onay-karti",
      kartId: "k1",
      no: 12,
      action: "birlestir",
    } as unknown as MeetingPending;
    const coordCard = {
      ...card,
      anahtar: "onay:k2",
      sender: { id: "koordinator", name: "Koordinatör" },
    } as unknown as MeetingPending;
    const her = { ...common, anahtar: "kizin:1", kind: "koordinator-izin" } as never;
    const list = teamPending([card, coordCard, her, permission]);
    expect(list.map((b) => [b.kind, b.role])).toEqual([
      ["onay-karti", "calisan5"],
      ["izin", "calisan5"],
    ]);
    // Terminali kilitleyen izin önce; o yoksa onay kartı.
    expect(pendingOfRole(list, "calisan5")?.kind).toBe("izin");
    expect(pendingOfRole(list.slice(0, 1), "calisan5")?.kind).toBe("onay-karti");
    expect(pendingOfRole(list, "calisan1")).toBeUndefined();
  });

  it("üst düğme kartlarla aynı kişileri kart sırasıyla yazar; onay kartı sayıyla eklenir", () => {
    const member = (role: string, name: string, type = "anket") =>
      ({
        ...common,
        anahtar: `${type}:${role}`,
        kind: type,
        role: role,
        sender: { id: role, name: name },
      }) as unknown as TeamPending;
    const itemOf = (b: TeamPending) => ({ key: b.anahtar, kind: b.kind });
    const mochi = member("calisan6", "Mochi (Fable 5.2)");
    const bolt = member("calisan5", "Bolt", "izin");
    const pixel = member("calisan1", "Pixel");
    const lunaCard = { key: "onay:136", kind: "onay-karti" };
    expect(pendingButtonText([], [])).toBeNull();
    expect(pendingButtonText([bolt], [itemOf(bolt)])).toBe("Bolt izin istiyor");
    // Liste zamana göre (Mochi önce) gelse de kart sırası: Bolt, Mochi. Luna'nın onay kartı adla değil.
    expect(pendingButtonText([mochi, bolt], [itemOf(mochi), itemOf(bolt), lunaCard])).toBe(
      "Bolt ve Mochi bekliyor · 1 onay",
    );
    expect(pendingButtonText([mochi, bolt, pixel], [])).toBe("Pixel, Bolt +1 bekliyor");
    expect(pendingButtonText([], [lunaCard])).toBe("1 onay bekliyor");
    // Çalışanın onay kartı ekip listesinde olsa da üst düğmede adla değil sayıyla yazılır.
    const lunaTeam = { ...member("calisan4", "Luna", "onay-karti"), anahtar: lunaCard.key };
    expect(pendingButtonText([lunaTeam], [lunaCard])).toBe("1 onay bekliyor");
    expect(pendingButtonText([bolt, lunaTeam], [itemOf(bolt), lunaCard])).toBe(
      "Bolt izin istiyor · 1 onay",
    );
  });

  it("pencere başlığı ve kısa bekleme", () => {
    expect(windowTitle("Workspace", 0)).toBe("Workspace");
    expect(windowTitle("Workspace", 2)).toBe("(2) Workspace");
    const t = Date.parse(common.time);
    expect(shortWaiting(common.time, t + 5 * 60_000)).toBe("5 dk bekliyor");
    expect(shortWaiting(common.time, t + 20_000)).toBe("az önce");
  });
});

describe("bekletilen oturumlar arası mesaj", () => {
  const held = (always: boolean) =>
    ({
      ...common,
      summary: "Bekletilen mesaj: from koordinator",
      kind: "izin",
      role: "calisan3",
      istem: {
        kind: "izin",
        variant: "bekletilen-mesaj",
        title: "Held message from another session",
        body: ["from koordinator"],
        question: "",
        options: [
          { no: 1, text: "Deliver this message to Claude" },
          { no: 2, text: "Deny — drop it and tell the sender it was declined" },
          ...(always ? [{ no: 3, text: "Always deliver in this session" }] : []),
        ],
      },
    }) as unknown as MeetingPending;

  it("kartta İlet, Her zaman ilet, Reddet; gövdeler seçenek numarasıyla", () => {
    const s = cardOptions(teamPending([held(true)])[0]!, permissionLabel);
    expect(s.map((x) => [x.label, x.kind])).toEqual([
      ["İlet", "evet"],
      ["Her zaman ilet", "diger"],
      ["Reddet", "ret"],
    ]);
    const g = { kind: "izin", role: "calisan3", time: common.time };
    expect(s.map((x) => x.body)).toEqual([
      { ...g, choice: 1 },
      { ...g, choice: 3 },
      { ...g, choice: "ret" },
    ]);
  });

  it("düğme gövdesi terminalde doğru seçeneğe giden tuşları üretir", () => {
    const b = teamPending([held(true)])[0]!;
    const s = cardOptions(b, permissionLabel);
    const key = (label: string) => {
      const g = s.find((x) => x.label === label)!.body as { choice: number | "ret" };
      return permissionKeys(g.choice, "bekletilen-mesaj").filter((t) => typeof t === "string");
    };
    // Her zaman ilet: Ctrl+X a → onay ekranı → ↓ ("Yes, in this session") → Enter.
    expect(key("Her zaman ilet")).toEqual(["\x18", "a", "\x1b[B", "\r"]);
    // İlet: odak "Deny"de başlar; ↑ başa, ↓ "Deliver", Enter.
    expect(key("İlet")).toEqual(["\x1b[A", "\x1b[B", "\r"]);
    expect(key("Reddet")).toEqual(["\x1b"]);
  });

  it("istemde her zaman ilet yoksa düğme de yok", () => {
    const s = cardOptions(teamPending([held(false)])[0]!, permissionLabel);
    expect(s.map((x) => x.label)).toEqual(["İlet", "Reddet"]);
  });
});
