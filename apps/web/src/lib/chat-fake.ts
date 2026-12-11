// /sohbet arka tarafı yokken (?sahte=1) arayüzü denemek için sahte konuşma ve akış.
import { teamName } from "@workspace/shared";
import type {
  ChatSettings,
  ChatFile,
  ChatClientMessage,
  ChatItem,
  ChatServerMessage,
} from "@workspace/shared";

const z = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const ANSWER = `Okay, there are two jobs:

1. **Torque calculation** — ${teamName("calisan4")} is updating it.
2. **Motor driver** comparison — ${teamName("calisan6")} has it.

| Driver | Current | Price |
|---|---|---|
| TMC2209 | 2 A | $12 |
| DRV8825 | 1.5 A | $6 |

I'll let you know when it's done.`;

const THINKING = `**Gathering the status**
The memory note and the latest commits are enough; no need to ask the team separately.

**Splitting off the stock problem**
Two parts are out of stock; the supplier research stays with ${teamName("calisan6")}.

I'll answer with a short summary.`;

/** ?sahte=1&soru=1: cevap bekleyen örnek soru kartı (iki soru, biri çoklu seçim). */
const FAKE_QUESTION: ChatItem = {
  id: "s8",
  at: z(1),
  kind: "soru",
  text: "Which material for the gripper? · Which tests should be run?",
  status: "bekliyor",
  questions: [
    {
      question: "Which material should the gripper fingers be printed in?",
      title: "Material",
      multi: false,
      options: [
        {
          label: "PETG (Recommended)",
          description: "Strong and flexible; prints without problems on the P1S.",
        },
        { label: "PLA", description: "Fast and cheap, but softens under heat." },
        { label: "ABS", description: "Durable; needs an enclosed chamber and ventilation." },
      ],
    },
    {
      question: "Which tests should be run after printing?",
      title: "Tests",
      multi: true,
      options: [
        { label: "Grip force", description: "Hold a 500 g load for 30 s." },
        { label: "Repeated open-close", description: "1000 cycles, wear check." },
        { label: "Dimension check", description: "±0.2 mm with calipers." },
      ],
    },
  ],
};

const fakeOption = (label: string, description: string) => ({ label, description });
const THEME_QUESTION = {
  question: "Which theme should the phone app use?",
  title: "Theme",
  multi: false,
  options: [
    fakeOption("Follow the device (Recommended)", "Light by day, dark at night; matches iOS."),
    fakeOption("Always light", "Warm ivory background everywhere."),
    fakeOption("Always dark", "Easier on the eyes at night."),
  ],
};
const LONG_TEXT =
  "This option keeps the current layout but moves the approval cards into a bottom sheet that slides up over the chat, so long descriptions like this one wrap across several lines on a narrow phone screen.";

/**
 * ?sahte=1&soru=<senaryo>: telefonda kart denemesi. tek (1 soru), uc (3), dort (4), uzun (uzun
 * soru + uzun seçenek metinleri, 4 seçenek); diğer değerler iki soruluk örnek kart.
 */
function fakeQuestionFor(scenario: string | null): Extract<ChatItem, { kind: "soru" }> {
  const base = FAKE_QUESTION as Extract<ChatItem, { kind: "soru" }>;
  const [material, tests] = base.questions;
  const extra = [
    {
      question: "Who should review the result?",
      title: "Review",
      multi: false,
      options: [
        fakeOption("Me", "I look at it on the phone."),
        fakeOption("Nobody", "Merge directly."),
      ],
    },
    {
      question: "When should the team start?",
      title: "Start",
      multi: false,
      options: [
        fakeOption("Now (Recommended)", "The queue is empty."),
        fakeOption("Tonight", "After the render finishes."),
        fakeOption("Tomorrow", "First thing in the morning."),
        fakeOption("Next week", "After the parts arrive."),
      ],
    },
  ];
  const longQuestion = {
    question:
      "The gripper redesign touches the wrist, the finger linkage and the cable routing at the same time; which of these directions should the team take for the next iteration, given that the print farm is busy until Thursday?",
    title: "Direction",
    multi: false,
    options: [
      fakeOption("Keep the linkage, reroute the cables (Recommended)", LONG_TEXT),
      fakeOption("Redesign the whole finger with a compliant hinge printed in TPU", LONG_TEXT),
      fakeOption(
        "Supercalifragilisticexpialidocious-unbreakable-option-label-without-spaces",
        LONG_TEXT,
      ),
      fakeOption("Wait", "Short one."),
    ],
  };
  const questions =
    scenario === "tek"
      ? [THEME_QUESTION]
      : scenario === "uc"
        ? [material!, tests!, extra[0]!]
        : scenario === "dort"
          ? [material!, tests!, extra[0]!, extra[1]!]
          : scenario === "uzun"
            ? [longQuestion]
            : base.questions;
  return { ...base, questions };
}

/** Sahte oturumun seçicileri: model ve kip seçimi burada tutulur. */
const FAKE_SESSION = "sahte-oturum";
const fakeSetting: ChatSettings = {
  model: "opus",
  mode: "auto",
  session: FAKE_SESSION,
  deepThink: false,
  models: [
    {
      value: "default",
      name: "Fable 5.2",
      description: "Most capable model; for hard and long tasks",
      resolved: "claude-fable-5-2",
    },
    {
      value: "opus",
      name: "Opus 5.5",
      description: "Strong and balanced for complex tasks",
      resolved: "claude-opus-5-5",
    },
    {
      value: "sonnet",
      name: "Sonnet 5.5",
      description: "Fast for everyday tasks",
      resolved: "claude-sonnet-5-5",
    },
    {
      value: "haiku",
      name: "Haiku 5.5",
      description: "Fastest for short tasks",
      resolved: "claude-haiku-5-5",
    },
  ],
  commands: [
    {
      name: "compact",
      description: "Summarize the conversation and clear the context",
      hint: "",
      builtin: true,
    },
    { name: "context", description: "Show context usage", hint: "", builtin: true },
    {
      name: "code-review",
      description: "Review the current changes",
      hint: "[level]",
      builtin: true,
    },
    { name: "init", description: "Create CLAUDE.md for the project", hint: "", builtin: true },
    {
      name: "security-review",
      description: "Look for security holes in the changes",
      hint: "",
      builtin: true,
    },
    { name: "humanizer", description: "Remove AI traces from the text", hint: "<text>" },
    { name: "dataviz", description: "Create a chart or data visual", hint: "" },
    {
      name: "ponytail",
      description: "Solve it with the smallest change",
      hint: "[lite|full|ultra]",
    },
  ],
};
const FAKE_FILES: ChatFile[] = [
  { path: "sistem/apps/web/src/components/coordinator/coordinator-chat.tsx", folder: false },
  { path: "sistem/apps/web/src/components/chat/tool-steps.tsx", folder: false },
  { path: "sistem/apps/web/src/components/chat/diff-display.tsx", folder: false },
  { path: "sistem/apps/coordinator/src/team/coordinator-session.ts", folder: false },
  { path: "sistem/packages/shared/src/sohbet-ws.ts", folder: false },
  { path: "projeler/desk-robot/firmware/src/main.cpp", folder: false },
  { path: "projeler/desk-robot/.memory/technical.md", folder: false },
  { path: "projeler/desk-robot/firmware", folder: true },
  { path: "data/owner-profile.md", folder: false },
];

/**
 * ?sahte=1&bos=1: boş sohbet (karşılama ve Mensyn işaretinin girişi); bos=calisiyor: boş sohbette
 * koordinatör çalışıyor (işarette bekleme dalgası). Görünüm denemesi için.
 */
function fakeEmpty(): "bos" | "calisiyor" | null {
  if (typeof location === "undefined") return null;
  const q = new URLSearchParams(location.search);
  const v = q.get("bos");
  return v === null ? null : v === "calisiyor" ? "calisiyor" : "bos";
}

/**
 * ?sahte=1&sahne=teslim: çalışanın biten işi + iki komut + sonuç kartı + koordinatör cevabı (sohbette
 * kapladığı yer denemesi). &ekipsoru=1 sona çalışanın açık sorusunu ekler.
 */
function fakeDeliveryScene(): ChatItem[] | null {
  if (typeof location === "undefined") return null;
  const q = new URLSearchParams(location.search);
  if (q.get("sahne") !== "teslim") return null;
  const items: ChatItem[] = [
    {
      id: "t1",
      at: z(9),
      kind: "kullanici",
      text: "Ekipten gelen mesajlar kırmızı nokta çıkarmasın.",
      session: FAKE_SESSION,
    },
    {
      id: "t2",
      at: z(3),
      kind: "ekip",
      from: "calisan3",
      text:
        "[workspace] [#207]\nBitti: UnreadType'ta ekip mesajı sessiz tur açıyor (sessiz sistem notu mantığı): ekip öğesi ve koordinatörün o turdaki düz cevabı kırmızı nokta çıkarmıyor; o turdaki soru (sarı) ve sonuç kartı (yeşil) sayılmaya devam ediyor. Bildirim taraması: ekip mesajları yalnız chat_items'a yazılıyor; masaüstü (answer/result-notification), telefon push (role=bildirim satırları) ve ses tetiklemiyor, ek değişiklik gerekmedi. 'Ekipten N güncelleme' satırına dokunulmadı. · Dosyalar: packages/db/src/sohbet-okunma.ts\n" +
        "Kanıt: vitest sohbet-okunma.test.ts → 12/12 geçti\nÖz puan: 4/5 · Eksikler: yok",
    },
    {
      id: "t3",
      at: z(2),
      kind: "arac",
      name: "Bash",
      summary: "task approve 207",
      text: "",
      detail: "ok",
    },
    {
      id: "t4",
      at: z(2),
      kind: "arac",
      name: "Bash",
      summary: "git log --oneline -3",
      text: "",
      detail: "3 satır",
    },
    {
      id: "t5",
      at: z(2),
      kind: "sonuc",
      title: "Ekip mesajları sessiz",
      text: "Ekipten gelen güncellemeler ve koordinatörün onlara verdiği ara cevaplar artık kenar çubuğunda kırmızı nokta çıkarmıyor. Soru ve sonuç kartları eskisi gibi bildiriliyor; değişiklik bir sonraki canlı güncellemeyle devreye girer.",
      items: [
        {
          kind: "kod",
          branch: "main",
          repo: "system",
          files: ["packages/db/src/sohbet-okunma.ts", "packages/db/src/sohbet-okunma.test.ts"],
        },
      ],
    },
    {
      id: "t6",
      at: z(2),
      kind: "asistan",
      done: true,
      text: "Ekipten gelen güncellemeler artık sol panelde kırmızı nokta çıkarmıyor. Masaüstü, telefon ya da sesli bildirim de üretmiyorlar; zaten üretmiyormuş, orada değişiklik gerekmedi. Size ait soru ve sonuç kartları eskisi gibi bildiriliyor. Değişikliğin kendi testleri geçti ama tam test takımı koşmadı; sonraki canlı güncellemeyle devreye girecek.",
    },
  ];
  // &gorsel=<mutlak yol>: aynı sahneye görsel önizlemeli ikinci bir sonuç kartı.
  const image = q.get("gorsel");
  if (image) {
    items.push({
      id: "t8",
      at: z(1),
      kind: "sonuc",
      title: "Kapak görseli hazır",
      text: "Koyu zemin üstünde sade tipografiyle kapak; telefon ve masaüstü kırpımları teslim klasöründe.",
      items: [
        {
          kind: "dosya",
          path: image,
          name: image.split(/[\\/]/).pop() ?? image,
          size: 412_000,
          fileType: "gorsel",
        },
      ],
    });
  }
  if (q.has("ekipsoru")) {
    items.push({
      id: "t7",
      at: z(1),
      kind: "ekip",
      from: "calisan2",
      text: "[workspace] [#208] Soru: Kart açıklaması tek satıra kırpılınca tam metin ayrıntıda mı dursun, yoksa iki satıra mı izin verelim?",
    });
  }
  return items;
}

export function fakeHistory(): ChatServerMessage {
  const empty = fakeEmpty();
  if (empty)
    return {
      t: "gecmis",
      settings: { ...fakeSetting },
      running: empty === "calisiyor",
      items: [],
      permissions: [],
    };
  const scene = fakeDeliveryScene();
  if (scene)
    return {
      t: "gecmis",
      settings: { ...fakeSetting },
      running: false,
      items: scene,
      permissions: [],
    };
  return {
    t: "gecmis",
    settings: { ...fakeSetting },
    running: false,
    contextTokens: 168_000,
    previous: {
      summary: `## Ongoing work\n- **Gripper:** STEP exported, assembly check is with ${teamName("calisan3")}.\n- **BOM:** two parts are out of stock; supplier research is ongoing.\n\n## Decisions\n- Base plate stays 6 mm aluminum.`,
      summaryAt: z(300),
      hasOlder: true,
    },
    items: [
      {
        id: "s1",
        at: z(14),
        kind: "kullanici",
        text: "Where do we stand on the robot arm today?",
        session: FAKE_SESSION,
      },
      {
        id: "s2",
        at: z(13),
        kind: "arac",
        name: "Read",
        summary: "projeler/desk-robot/.memory/status.md",
        text: "",
        detail: "42 lines read",
      },
      {
        id: "s3",
        at: z(13),
        kind: "arac",
        name: "Bash",
        summary: "git log --oneline -5",
        text: "",
        detail: `${JSON.stringify({ command: "git log --oneline -5" }, null, 2)}\n\n— result —\na1b2c3d Add gripper STEP\n9f8e7d6 Update BOM`,
      },
      {
        id: "s3e",
        at: z(13),
        kind: "arac",
        name: "Edit",
        summary: "projeler/desk-robot/.memory/status.md",
        text: "",
        detail: JSON.stringify(
          {
            file_path: "projeler/desk-robot/.memory/status.md",
            old_string: "## Gripper\n- Assembly check pending\n- STEP exported",
            new_string:
              "## Gripper\n- Assembly check clean (2026-10-30)\n- STEP exported\n- BOM: two parts out of stock",
          },
          null,
          2,
        ),
      },
      { id: "s3d", at: z(12), kind: "dusunme", text: THINKING, done: true, seconds: 44 },
      {
        id: "s4",
        at: z(12),
        kind: "asistan",
        done: true,
        text: `In short, the status is:\n\n- The gripper model is done, the assembly check is **clean**.\n- Two parts in the BOM are out of stock.\n\n\`\`\`python\ndef torque(force, arm=0.12):\n    # N·m, arm in meters\n    return round(force * arm, 2)\n\nprint(torque(9.81 * 0.5), \"N·m\")\n\`\`\`\n\nIf you like, I'll hand the stock problem to ${teamName("calisan6")}.`,
      },
      {
        id: "s5",
        at: z(9),
        kind: "ekip",
        from: "calisan6",
        text: "I found 3 suppliers for the TMC2209; the cheapest is $12, delivered in 2 days.",
      },
      { id: "s6", at: z(8), kind: "sistem", text: `${teamName("calisan4")} took the task` },
      {
        id: "s7",
        at: z(6),
        kind: "soru",
        text: "Which driver should we go with?",
        status: "cevaplandi",
        questions: [
          {
            question: "Which driver should we go with?",
            title: "Driver",
            multi: false,
            options: [
              { label: "TMC2209 (Recommended)", description: "Quiet, 2 A; in stock." },
              { label: "DRV8825", description: "Cheap but noisy." },
            ],
          },
        ],
        answers: { "Which driver should we go with?": "TMC2209 (Recommended)" },
      },
      ...(new URLSearchParams(location.search).has("soru")
        ? [fakeQuestionFor(new URLSearchParams(location.search).get("soru"))]
        : []),
    ],
    permissions: [],
    todos: [
      { id: "1", text: "Update the torque calculation", status: "bitti" },
      {
        id: "2",
        text: "Compare the motor drivers",
        activeText: "Comparing the motor drivers",
        status: "suruyor",
      },
      { id: "3", text: "Update the BOM and verify stock", status: "bekliyor" },
      { id: "4", text: "Send a single summary", status: "bekliyor" },
    ],
  };
}

/** Gönderilen mesaja sahte akış: araç, izin, parça parça yanıt. */
export function fakeAnswer(m: ChatClientMessage, emit: (m: ChatServerMessage) => void): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const at = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
  if (m.t === "eski") {
    at(250, () =>
      emit({
        t: "eski",
        before: m.before,
        hasOlder: false,
        items: [
          {
            id: "e1",
            at: z(320),
            kind: "kullanici",
            text: "How many mm should the base plate be?",
          },
          {
            id: "e2",
            at: z(319),
            kind: "asistan",
            text: "6 mm aluminum is enough; by the torque calculation the flex stays under 0.02 mm.",
            done: true,
          },
        ],
      }),
    );
    return () => timers.forEach(clearTimeout);
  }
  if (m.t === "ayar") {
    fakeSetting.deepThink = m.deepThink;
    at(60, () => emit({ t: "ayarlar", settings: { ...fakeSetting } }));
    return () => timers.forEach(clearTimeout);
  }
  if (m.t === "dosya_ara") {
    const s = m.query.toLowerCase();
    at(90, () =>
      emit({
        t: "dosyalar",
        requestId: m.requestId,
        files: FAKE_FILES.filter((d) => d.path.toLowerCase().includes(s)),
      }),
    );
    return () => timers.forEach(clearTimeout);
  }
  if (m.t === "duzenle") {
    // Sahte geri sarma: baştaki örnek mesaja döner ve yeni metni gönderilmiş gibi yanıtlar.
    const g = fakeHistory();
    if (g.t === "gecmis") {
      const order = g.items.findIndex((o) => o.id === m.id);
      const old = g.items[order];
      emit({ ...g, items: order >= 0 ? g.items.slice(0, order) : g.items });
      const text = m.text ?? (old?.kind === "kullanici" ? old.text : "Try again");
      const cancel = fakeAnswer({ t: "gonder", text: text }, emit);
      return () => {
        timers.forEach(clearTimeout);
        cancel();
      };
    }
  }
  if (m.t === "gonder") {
    const id = `k${Date.now()}`;
    emit({
      t: "mesaj",
      item: {
        id: `u${id}`,
        at: z(0),
        kind: "kullanici",
        text: m.text,
        session: FAKE_SESSION,
        ...(m.attachments ? { attachments: m.attachments } : {}),
      },
    });
    emit({ t: "durum", running: true, action: "Thinking" });
    const did = `d${id}`;
    emit({ t: "mesaj", item: { id: did, at: z(0), kind: "dusunme", text: "", done: false } });
    const thought = THINKING.split(/(?<=\s)/);
    thought.forEach((w, i) => at(i * 12, () => emit({ t: "parca", id: did, text: w })));
    at(500, () =>
      emit({
        t: "mesaj",
        item: { id: did, at: z(0), kind: "dusunme", text: THINKING, done: true, seconds: 0.5 },
      }),
    );
    at(600, () => {
      emit({
        t: "mesaj",
        item: {
          id: `t${id}`,
          at: z(0),
          kind: "arac",
          name: "SendMessage",
          summary: `→ ${teamName("calisan4")}: update the torque calculation`,
          text: "",
        },
      });
      emit({
        t: "izin",
        permission: {
          id: `i${id}`,
          tool: "Bash",
          summary: "git push origin main",
          detail: "Push to the remote repository",
          status: "bekliyor",
        },
      });
    });
    at(1200, () =>
      emit({ t: "mesaj", item: { id, at: z(0), kind: "asistan", text: "", done: false } }),
    );
    const words = ANSWER.split(/(?<=\s)/);
    words.forEach((w, i) => at(1300 + i * 25, () => emit({ t: "parca", id, text: w })));
    at(1400 + words.length * 25, () => {
      emit({ t: "mesaj", item: { id, at: z(0), kind: "asistan", text: ANSWER, done: true } });
      emit({ t: "durum", running: false });
    });
  } else if (m.t === "izin_cevap") {
    emit({
      t: "izin",
      permission: {
        id: m.id,
        tool: "Bash",
        summary: "git push origin main",
        status: m.permission ? "izin" : "ret",
      },
    });
  } else if (m.t === "soru_cevap") {
    if (FAKE_QUESTION.kind === "soru") {
      emit({
        t: "mesaj",
        item: {
          ...fakeQuestionFor(new URLSearchParams(location.search).get("soru")),
          status: m.answers ? "cevaplandi" : "atlandi",
          ...(m.answers ? { answers: m.answers } : {}),
        },
      });
    }
  } else {
    emit({ t: "durum", running: false });
  }
  return () => timers.forEach(clearTimeout);
}

/** ?sahte=1&ses=<durum>: konuşma kartını mikrofonsuz göstermek için (görünüm denemesi). */
export function fakeVoiceStatus(): string | null {
  const q = new URLSearchParams(location.search);
  return q.has("sahte") ? q.get("ses") : null;
}
