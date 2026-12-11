// Takılı izin istemi ayrıştırma: Claude Code 2.1.283'ün gerçek ekranları (deneme oturumundan, 2026-10-30).
import { describe, expect, it } from "vitest";
import { surveyQuestions, memberAction } from "./activity";
import {
  extractPermissionPrompt,
  permissionPromptExists,
  extractQuestionCard,
} from "./permission-screen";
import {
  PERMISSION_PROMPT_334,
  FAKE_PROMPT_TEXT_334,
  FAKE_PROMPT_TURN_WHILE_LASTING_334,
} from "./permission-screen.samples";

const LINE = "─".repeat(110);

const BASH = [
  "❯ Bash aracıyla şu komutu çalıştır",
  "  Dosyaya toplanti-izin-denemesi yazıyor",
  "  ⎿  $ echo toplanti-izin-denemesi > C:/Workspace/veri/gecici/toplanti/izin.txt",
  "",
  LINE,
  " Bash command",
  "",
  "   echo toplanti-izin-denemesi > C:/Workspace/veri/gecici/toplanti/izin.txt",
  "   Dosyaya toplanti-izin-denemesi yazıyor",
  "",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and always allow access to C:\\Workspace\\veri\\gecici\\toplanti from this project",
  "   3. No",
  "",
  " Esc to cancel · Tab to amend",
].join("\n");

describe("izin istemi ekrandan", () => {
  it("Bash istemi: başlık, komut, soru ve seçenekler", () => {
    expect(extractPermissionPrompt(BASH)).toEqual({
      kind: "izin",
      title: "Bash command",
      body: [
        "echo toplanti-izin-denemesi > C:/Workspace/veri/gecici/toplanti/izin.txt",
        "Dosyaya toplanti-izin-denemesi yazıyor",
      ],
      question: "Do you want to proceed?",
      options: [
        { no: 1, text: "Yes" },
        {
          no: 2,
          text: "Yes, and always allow access to C:\\Workspace\\veri\\gecici\\toplanti from this project",
        },
        { no: 3, text: "No" },
      ],
    });
  });

  it("sarılmış seçenek satırı öncekine eklenir", () => {
    const screen = BASH.replace("from this project", "from\n      this project");
    expect(extractPermissionPrompt(screen)?.options[1]?.text).toMatch(/from this project$/);
  });

  it("istem yoksa null (boştaki ekran, soru kartı)", () => {
    expect(
      extractPermissionPrompt("❯ \n" + LINE + "\n  ⏸ manual mode on · ? for shortcuts"),
    ).toBeNull();
    const questionCard = [LINE, " ☐ Renk ", "Hangi renk?", "❯ 1. Kırmızı", "  2. Mavi"].join("\n");
    // Soru kartı izin istemi değildir (ayrı okunur: soruKartiAyikla).
    expect(extractPermissionPrompt(questionCard)).toBeNull();
  });

  it("uzun gövde kırpılır", () => {
    const long = BASH.replace(
      " Do you want",
      Array.from({ length: 40 }, (_, i) => `   satır ${i}`).join("\n") + "\n Do you want",
    );
    expect(extractPermissionPrompt(long)!.body.length).toBeLessThanOrEqual(18);
  });
});

// Hayalet izin (2026-12-03): Byte cevabına "❯ 1. Yes" yazınca kart "onay bekliyor"a geçti, seçenek
// okunamadığı için yalnız Reddet çıktı. Örnekler gerçek 2.1.334 ekranları (izin-ekrani.ornekler.ts).
describe("yalnız gerçek istem çerçevesi istemdir (2.1.334 gerçek ekranlar)", () => {
  it("gerçek Bash istemi: başlık, komut ve dört seçenek; kesikli çizgi ve ipucu gövdeye girmez", () => {
    expect(permissionPromptExists(PERMISSION_PROMPT_334)).toBe(true);
    expect(extractPermissionPrompt(PERMISSION_PROMPT_334)).toEqual({
      kind: "izin",
      title: "Bash command",
      body: [
        "Write hayalet-deneme text to the specified file",
        "echo hayalet-deneme > C:/Workspace/veri/gecici/hayalet-izin/a.txt",
      ],
      question: "Do you want to proceed?",
      options: [
        { no: 1, text: "Yes" },
        {
          no: 2,
          text: "Yes, and always allow access to C:\\Workspace\\veri\\gecici\\hayalet-izin from this project",
        },
        {
          no: 3,
          text: "Yes, and switch to auto mode · auto mode handles these prompts for you",
        },
        { no: 4, text: "No" },
      ],
    });
  });

  it("ajanın cevabındaki ve araç çıktısındaki istem metni istem değildir (auto mod, tur bitti)", () => {
    // Ekranda "Do you want to proceed?", "❯ 1. Yes" ve "Esc to cancel" geçiyor; hiçbiri çerçeve değil.
    expect(FAKE_PROMPT_TEXT_334).toMatch(/Do you want to proceed\?/);
    expect(FAKE_PROMPT_TEXT_334).toMatch(/❯ 1\. Yes/);
    expect(FAKE_PROMPT_TEXT_334).toMatch(/Allowed by auto mode/);
    expect(extractPermissionPrompt(FAKE_PROMPT_TEXT_334)).toBeNull();
    expect(permissionPromptExists(FAKE_PROMPT_TEXT_334)).toBe(false);
  });

  it("tur sürerken kullanıcı isteminde geçen istem metni de istem değildir", () => {
    expect(permissionPromptExists(FAKE_PROMPT_TURN_WHILE_LASTING_334)).toBe(false);
  });

  it('Byte\'ın cümlesi: satır içinde geçen "❯ 1. Yes" ve "Deliver this message to Claude"', () => {
    const screen = [
      '● Şimdi yeni oturum ekranında "❯ 1. Yes" içeren hangi istemin çıktığını buluyorum.',
      '  Bekletilen mesajda "Deliver this message to Claude" ve "Deny — drop it" seçenekleri var.',
      "",
      "✻ Churning… (12s · ↓ 310 tokens)",
      "",
      LINE,
      "❯ ",
      LINE,
      "  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt",
    ].join("\n");
    expect(permissionPromptExists(screen)).toBe(false);
  });

  it('araç çıktısında iç içe Claude Code ekranı (Luna, "Yes, try it"): altında giriş kutusu var', () => {
    // Oturum kaydındaki araç çıktısından kuruldu (ekranın kendisi kaydedilmedi).
    const screen = [
      "● Bash(node deneme.cjs)",
      "  ⎿   ▐▛███▜▌   Claude Code v2.1.334",
      "     ▝▜█████▛▘  Opus 5.5 with high effort · Claude Max",
      "      Try the new fullscreen renderer?",
      "      ❯ 1. Yes, try it",
      "        2. Not now",
      "      Enter to confirm · Esc to cancel",
      "",
      LINE,
      "❯ ",
      LINE,
      "  ⏵⏵ auto mode on (shift+tab to cycle)",
    ].join("\n");
    expect(permissionPromptExists(screen)).toBe(false);
  });

  it("gerçek istemin altına giriş kutusu çizilmişse (istem kapandı, ekran eski) istem sayılmaz", () => {
    const screen = [PERMISSION_PROMPT_334, "❯ ", LINE, "  ⏸ manual mode on · ? for shortcuts"].join(
      "\n",
    );
    expect(permissionPromptExists(screen)).toBe(false);
  });

  it("seçim imleci başka seçenekteyken de okunur; imleçsiz numaralı liste istem değildir", () => {
    const browsed = PERMISSION_PROMPT_334.replace(" ❯ 1. Yes", "   1. Yes").replace(
      "   4. No",
      " ❯ 4. No",
    );
    expect(extractPermissionPrompt(browsed)?.options).toHaveLength(4);
    expect(permissionPromptExists(PERMISSION_PROMPT_334.replace(" ❯ 1. Yes", "   1. Yes"))).toBe(
      false,
    );
  });
});

describe("soru kartı (AskUserQuestion) ayrıntısı", () => {
  const input = {
    questions: [
      {
        question: "Hangi renk?",
        header: "Renk",
        options: [{ label: "Kırmızı", description: "sıcak" }, { label: "Mavi" }],
        multiSelect: false,
      },
      { question: "Bozuk" },
    ],
  };

  it("girdi → anket soruları (bozuk soru atlanır)", () => {
    expect(surveyQuestions(input)).toEqual([
      {
        question: "Hangi renk?",
        title: "Renk",
        options: [
          { label: "Kırmızı", description: "sıcak" },
          { label: "Mavi", description: "" },
        ],
        multi: false,
      },
    ]);
  });

  it("bekleyen soru kartı eylemi soruları taşır", () => {
    const time = new Date().toISOString();
    const summary = {
      pendingTool: { id: "t1", name: "AskUserQuestion", input, time: time },
    } as unknown as Parameters<typeof memberAction>[0];
    const e = memberAction(summary, { open: true, approvalTime: null }, Date.now());
    expect(e?.kind).toBe("cevap");
    expect(e?.pending).toEqual({ kind: "anket", questions: surveyQuestions(input) });
  });
});

describe("soru kartı ekrandan (kart cevaplanana dek kayıtta yok)", () => {
  const SINGLE = [
    LINE,
    " ☐ Renk ",
    "Toplantı denemesi: hangi renk?",
    "❯ 1. Kırmızı",
    "     Kırmızı rengi seç",
    "  2. Mavi",
    "     Mavi rengi seç",
    "  3. Type something.",
    LINE,
    "  4. Chat about this",
    "Enter to select · ↑/↓ to navigate · Esc to cancel",
  ].join("\n");

  it("tek question: soru, seçenekler, açıklama ve Diğer numarası; izin istemi sayılmaz", () => {
    expect(extractQuestionCard(SINGLE)).toEqual({
      kind: "ekran-anket",
      tabs: [],
      question: {
        text: "Toplantı denemesi: hangi renk?",
        title: "Renk",
        multi: false,
        options: [
          { no: 1, label: "Kırmızı", description: "Kırmızı rengi seç" },
          { no: 2, label: "Mavi", description: "Mavi rengi seç" },
        ],
        otherNo: 3,
      },
    });
    expect(extractQuestionCard(BASH)).toBeNull();
  });

  it("çoklu seçim: sekmeler ve işaretliler", () => {
    const screen = [
      LINE,
      "←  ☒ Renk  ☐ Meyve  ✔ Submit  →",
      "Hangi meyveler?",
      "❯ 1. [ ] Elma",
      "  2. [✔] Kiraz",
      "  3. [ ] Type something",
      "     Submit",
      LINE,
      "  4. Chat about this",
      "Enter to select · Tab/Arrow keys to navigate · Esc to cancel",
    ].join("\n");
    const k = extractQuestionCard(screen)!;
    expect(k.tabs).toEqual([
      { title: "Renk", answered: true },
      { title: "Meyve", answered: false },
    ]);
    expect(k.question?.multi).toBe(true);
    expect(k.question?.options.map((s) => [s.no, s.marked])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(k.question?.otherNo).toBe(3);
  });

  it("gözden geçirme ekranı", () => {
    const screen = [
      LINE,
      "←  ☒ Renk  ☐ Meyve  ✔ Submit  →",
      "Review your answers",
      "⚠ You have not answered all questions",
      " ● Hangi renk?",
      "   → Kırmızı",
      "Ready to submit your answers?",
      "❯ 1. Submit answers",
      "  2. Cancel",
    ].join("\n");
    expect(extractQuestionCard(screen)).toMatchObject({
      question: null,
      review: { lines: ["Hangi renk? → Kırmızı"], warning: "You have not answered all questions" },
    });
  });

  it("ipucu satırı izin gövdesine girmez", () => {
    const screen = BASH.replace(
      " Bash command\n",
      " Bash command\n Tip: auto mode handles these prompts for you\n",
    );
    expect(extractPermissionPrompt(screen)?.body[0]).toMatch(/^echo/);
  });
});

// Bekletilen oturumlar arası mesaj istemi: metinler Claude Code 2.1.332 exe'sindeki istem kodundan
// (DUe/IUe, 2026-11-26). Çerçeve çizimi Ink'in yuvarlak kutusu varsayıldı; ayrıştırıcı kenarsız da okur.
const HELD = [
  "✻ Worked for 2m 3s",
  "",
  "╭─ Held message from another session ─────────────────────────────────────────────────╮",
  "│ Another Claude session sent a message: from uds:\\\\.\\pipe\\LOCAL\\cc-msg-c40e15 (peer │",
  "│ claims name: koordinator)                                                              │",
  "│ The sending session's permission mode class doesn't match this session's, so it wasn't │",
  "│ delivered automatically.                                                               │",
  "│ Message body (this is what will be delivered):                                         │",
  "│ ╭────────────────────────────────────────────────────────────────────────────────────╮ │",
  "│ │ [workspace] Yeni iş: ekip kartı                                                     │ │",
  "│ ╰────────────────────────────────────────────────────────────────────────────────────╯ │",
  "│ ❯ Deny — drop it and tell the sender it was declined                                    │",
  "│   Deliver this message to Claude                                                        │",
  "│ ctrl+x a to always deliver ›                                                            │",
  "╰─────────────────────────────────────────────────────────────────────────────────────────╯",
].join("\n");

describe("bekletilen oturumlar arası mesaj istemi", () => {
  it("gönderen, gövde ve üç seçenek (ilet, reddet, her zaman ilet)", () => {
    const i = extractPermissionPrompt(HELD);
    expect(i).toMatchObject({
      kind: "izin",
      variant: "bekletilen-mesaj",
      title: "Held message from another session",
      question: "",
      options: [
        { no: 1, text: "Deliver this message to Claude" },
        { no: 2, text: "Deny — drop it and tell the sender it was declined" },
        { no: 3, text: "Always deliver in this session" },
      ],
    });
    expect(i!.body[0]).toMatch(/^from uds:.*cc-msg-c40e15/);
    expect(i!.body).toContain("[workspace] Yeni iş: ekip kartı");
    expect(permissionPromptExists(HELD)).toBe(true);
  });

  it("kısayol ipucu yoksa (bypass ya da /config yolu) her zaman ilet sunulmaz", () => {
    const screen = HELD.replace(
      "ctrl+x a to always deliver ›",
      "To always deliver in this session, see /config.",
    );
    expect(extractPermissionPrompt(screen)!.options.map((s) => s.no)).toEqual([1, 2]);
  });

  it("çerçevesiz dar ekran (From satırı) da okunur", () => {
    const screen = [
      " Held message from another session",
      " From koordinator-oyun-projesi",
      "   Deny — drop it and tell the sender it was declined",
      " ❯ Deliver this message to Claude",
      " ctrl+x a to always deliver ›",
    ].join("\n");
    const i = extractPermissionPrompt(screen)!;
    expect(i.variant).toBe("bekletilen-mesaj");
    expect(i.body).toEqual(["from koordinator-oyun-projesi"]);
    expect(i.options).toHaveLength(3);
  });

  it("sıradan izin istemi bekletilen sayılmaz", () => {
    expect(extractPermissionPrompt(BASH)?.variant).toBeUndefined();
  });
});
