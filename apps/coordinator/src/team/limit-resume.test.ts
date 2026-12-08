import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionFileFinder, sessionSummary } from "./activity";
import {
  CONTINUE_TEXT,
  teamLimitSessions,
  LIMIT_FILE,
  limitStatus,
  LimitWatcher,
  limitText,
  readLimit,
  fromTextReset,
  summaryText,
  RESET_SHARE_MS,
  nextAttempt,
  POLL_MS,
  type BekleyenLimit,
  type LimitSession,
} from "./limit-resume";
import { readSessions } from "./terminals";

// Çalışan kaydı örneği (Claude Code JSONL biçimi, kimlikler uydurma): satır 14 limit hatası (resetsAt 1793640600 = 20:30 TSİ),
// 15 "continuing automatically at 8:30pm", 16 tur sonu; 17–21 Claude Code'un kendi devamı.
const EXAMPLE = readFileSync(join(__dirname, "limit-resume.sample.jsonl"), "utf8").trim().split("\n");
const ATLIMIT = EXAMPLE.slice(0, 16);
const RESET = Date.parse("2026-11-02T17:30:00.000Z");

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;

/** Limit kaydı (Claude Code'un yazdığı biçim; quotaLimits isteğe bağlı). */
function limitLine(time: string, text: string, resetsAt?: number, sidechain = false): string {
  return JSON.stringify({
    type: "assistant",
    isSidechain: sidechain,
    timestamp: time,
    message: { model: "<synthetic>", role: "assistant", content: [{ type: "text", text: text }] },
    ...(resetsAt
      ? { quotaLimits: { status: "rejected", resetsAt, rateLimitType: "five_hour" } }
      : {}),
    error: "rate_limit",
    isApiErrorMessage: true,
    apiErrorStatus: 429,
  });
}
const prompt = (time: string, text = "devam") =>
  JSON.stringify({ type: "user", timestamp: time, message: { role: "user", content: text } });
const answer = (time: string) =>
  JSON.stringify({
    type: "assistant",
    timestamp: time,
    message: { model: "claude-opus-5-5", content: [{ type: "text", text: "tamam" }] },
  });

describe("limitDurumu (gerçek kayıt)", () => {
  it("limit kaydı son anlamlı kayıtsa limitte; saat quotaLimits.resetsAt'ten", () => {
    const l = limitStatus(ATLIMIT);
    expect(l).not.toBeNull();
    expect(l!.metin).toBe("You've hit your session limit · resets 8:30pm (Europe/Istanbul)");
    expect(l!.sifirlanma).toBe(new Date(RESET).toISOString());
    expect(l!.tur).toBe("five_hour");
    expect(l!.zaman).toBe("2026-11-02T17:16:10.571Z");
  });

  it("metinden çıkan saat resetsAt ile aynı (Europe/Istanbul, 8:30pm = 17:30Z)", () => {
    const l = limitStatus(ATLIMIT)!;
    expect(fromTextReset(l.metin, Date.parse(l.zaman))).toBe(RESET);
  });

  it("Claude Code kendisi devam ettiyse (sıfırlanma istemi + cevap) limitte değil", () => {
    expect(limitStatus(EXAMPLE)).toBeNull();
  });

  it("limit kaydından sonra yalnız sistem kayıtları varsa tur bitmiştir (üye boşta görünür)", () => {
    expect(sessionSummary(ATLIMIT).kind).toBeNull();
  });
});

describe("limitDurumu (kurallar)", () => {
  it("istem limiti temizler; istemin kendisi de limite çarparsa yine limitte (yeni saat)", () => {
    const l1 = limitLine(
      "2026-12-02T01:00:00Z",
      "You've hit your 5-hour limit · resets 4:30am (Europe/Istanbul)",
    );
    expect(limitStatus([l1, prompt("2026-12-02T01:10:00Z")])).toBeNull();
    const l2 = limitLine(
      "2026-12-02T01:10:01Z",
      "You've hit your 5-hour limit · resets 4:30am (Europe/Istanbul)",
    );
    expect(limitStatus([l1, prompt("2026-12-02T01:10:00Z"), l2])?.zaman).toBe(
      "2026-12-02T01:10:01Z",
    );
  });

  it("gerçek model cevabı limiti temizler; yardımcı ajan (sidechain) kayıtları sayılmaz", () => {
    const l = limitLine(
      "2026-12-02T01:00:00Z",
      "You've hit your 5-hour limit · resets 4:30am (Europe/Istanbul)",
    );
    expect(limitStatus([l, answer("2026-12-02T02:00:00Z")])).toBeNull();
    const side = limitLine(
      "2026-12-02T01:00:00Z",
      "You've hit your 5-hour limit · resets 4:30am",
      undefined,
      true,
    );
    expect(limitStatus([answer("2026-12-02T00:59:00Z"), side])).toBeNull();
  });

  it("limit dışı API hatası limit sayılmaz; bozuk satır atlanır", () => {
    const error = JSON.stringify({
      type: "assistant",
      isApiErrorMessage: true,
      timestamp: "2026-12-02T01:00:00Z",
      message: {
        model: "<synthetic>",
        content: [{ type: "text", text: "API Error: Server error mid-response." }],
      },
    });
    expect(limitStatus([error, "{bozuk"])).toBeNull();
  });

  it("quotaLimits yoksa saat metinden", () => {
    const l = limitStatus([
      limitLine(
        "2026-12-02T01:00:00Z",
        "You've hit your 5-hour limit · resets 7:30am (Europe/Istanbul)",
      ),
    ]);
    expect(l?.sifirlanma).toBe("2026-12-02T04:30:00.000Z");
  });
});

describe("metindenSifirlanma (Europe/Istanbul)", () => {
  // 2026-12-02T01:00Z = 04:00 TSİ
  const t = Date.parse("2026-12-02T01:00:00Z");
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

  it.each([
    ["You've hit your 5-hour limit · resets 7:30am (Europe/Istanbul)", "2026-12-02T04:30:00.000Z"],
    ["You've hit your session limit · resets 5am (Europe/Istanbul)", "2026-12-02T02:00:00.000Z"],
    // saat geçtiyse ertesi gün: 03:50 TSİ < 04:00
    ["You've hit your 5-hour limit · resets 3:50am (Europe/Istanbul)", "2026-12-03T00:50:00.000Z"],
    ["You've hit your 5-hour limit · resets 9:50pm (Europe/Istanbul)", "2026-12-02T18:50:00.000Z"],
    ["You've hit your session limit · resets 12am (Europe/Istanbul)", "2026-12-02T21:00:00.000Z"],
    [
      "You've hit your session limit · resets 12:15pm (Europe/Istanbul)",
      "2026-12-02T09:15:00.000Z",
    ],
    // dilim yazmıyorsa Europe/Istanbul
    ["5-hour limit reached ∙ resets 6pm", "2026-12-02T15:00:00.000Z"],
    [
      "You've hit your weekly limit · resets Dec 4, 3pm (Europe/Istanbul)",
      "2026-12-04T12:00:00.000Z",
    ],
    ["You've hit your weekly limit · resets Dec 4 at 3:30pm", "2026-12-04T12:30:00.000Z"],
    // Aralık'ta Ocak tarihi: gelecek yıl
    [
      "You've hit your weekly limit · resets Jan 2, 9am (Europe/Istanbul)",
      "2027-01-02T06:00:00.000Z",
    ],
    ["Claude AI usage limit reached|1793640600", "2026-11-02T17:30:00.000Z"],
    ["Usage limit reached · resets in 2h 30m", "2026-12-02T03:30:00.000Z"],
    ["You've hit your 5-hour limit · resets 19:30", "2026-12-02T16:30:00.000Z"],
    // başka dilim (kış saati, UTC-5)
    ["You've hit your 5-hour limit · resets 8am (America/New_York)", "2026-12-02T13:00:00.000Z"],
  ])("%s", (text, expected) => {
    expect(iso(fromTextReset(text, t))).toBe(expected);
  });

  it("saat yoksa null", () => {
    expect(fromTextReset("You've hit your usage limit", t)).toBeNull();
    expect(fromTextReset("resets soon", t)).toBeNull();
  });

  it("yaz saati olan dilimde doğru kayma (New York, Temmuz UTC-4)", () => {
    const write = Date.parse("2026-07-10T10:00:00Z"); // 06:00 EDT
    expect(iso(fromTextReset("resets 8am (America/New_York)", write))).toBe(
      "2026-07-10T12:00:00.000Z",
    );
  });
});

describe("sonrakiDeneme", () => {
  const b = (x: Partial<BekleyenLimit>): BekleyenLimit => ({
    id: "calisan1",
    ad: "Pixel",
    sid: "s",
    record: "2026-12-02T01:00:00.000Z",
    sifirlanma: "2026-12-02T04:30:00.000Z",
    metin: "",
    algilandi: "2026-12-02T01:00:00.000Z",
    deneme: 0,
    ...x,
  });
  it("saat biliniyorsa saat + pay", () => {
    expect(nextAttempt(b({}))).toBe(Date.parse("2026-12-02T04:30:00Z") + RESET_SHARE_MS);
  });
  it("saat yoksa kayıttan yoklama aralığı sonra", () => {
    expect(nextAttempt(b({ sifirlanma: null }))).toBe(
      Date.parse("2026-12-02T01:00:00Z") + POLL_MS,
    );
  });
  it("gönderim yine limite çarptı, yeni saat gelmediyse gönderimden yoklama aralığı sonra (döngü yok)", () => {
    const g = "2026-12-02T04:35:00.000Z";
    expect(
      nextAttempt(b({ record: "2026-12-02T04:35:01.000Z", gonderim: { zaman: g, record: "x" } })),
    ).toBe(Date.parse("2026-12-02T04:35:01Z") + POLL_MS);
  });
  it("gönderim yine limite çarptı ve yeni saat geldiyse yeni saat + pay", () => {
    const x = b({
      record: "2026-12-02T04:35:01.000Z",
      sifirlanma: "2026-12-02T09:30:00.000Z",
      gonderim: { zaman: "2026-12-02T04:35:00.000Z", record: "y" },
    });
    expect(nextAttempt(x)).toBe(Date.parse("2026-12-02T09:30:00Z") + RESET_SHARE_MS);
  });
});

describe("LimitBekcisi", () => {
  let dir: string;
  let hour: number;
  let records: Record<string, string[]>;
  let busy: Set<string>;
  let sent: { id: string; metin: string }[];
  let notifications: string[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "limit-"));
    hour = Date.parse("2026-12-02T01:00:30Z");
    records = {};
    busy = new Set();
    sent = [];
    notifications = [];
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = (id: string) => {
    const path = join(dir, `${id}.jsonl`);
    writeFileSync(path, `${(records[id] ?? []).join("\n")}\n`);
    return path;
  };
  const session = (id: string, name: string, summaryTakes = false): LimitSession => ({
    id,
    ad: name,
    sid: `sid-${id}`,
    dosya: write(id),
    busy: busy.has(id),
    gonder: (text) => {
      sent.push({ id, metin: text });
      return true;
    },
    ...(summaryTakes ? { summaryTakes: summaryTakes } : {}),
  });
  let list: () => LimitSession[];
  const watcher = () =>
    new LimitWatcher({
      dosya: join(dir, LIMIT_FILE),
      oturumlar: () => list(),
      notify: (m) => notifications.push(m),
      log,
      now: () => hour,
    });
  const L = (
    z: string,
    text = "You've hit your 5-hour limit · resets 4:30am (Europe/Istanbul)",
    r?: number,
  ) => limitLine(z, text, r);

  it("algılar, kalıcı yazar; sıfırlanma + pay gelmeden göndermez, gelince bir kez gönderir", () => {
    records.calisan1 = [prompt("2026-12-02T00:59:00Z"), L("2026-12-02T01:00:00Z")];
    records.calisan2 = [prompt("2026-12-02T00:50:00Z"), answer("2026-12-02T00:55:00Z")]; // boşta
    list = () => [session("calisan1", "Pixel"), session("calisan2", "Byte")];
    const b = watcher();
    expect(b.tick()).toEqual([]);
    const d = readLimit(join(dir, LIMIT_FILE))!;
    expect(d.bekleyenler.map((x) => [x.id, x.sifirlanma])).toEqual([
      ["calisan1", "2026-12-02T01:30:00.000Z"],
    ]);
    hour = Date.parse("2026-12-02T01:34:59Z");
    expect(b.tick()).toEqual([]);
    hour = Date.parse("2026-12-02T01:35:00Z");
    expect(b.tick()).toEqual(["calisan1"]);
    expect(sent).toEqual([{ id: "calisan1", metin: CONTINUE_TEXT }]);
    expect(notifications).toEqual([summaryText(["Pixel"])]);
    expect(notifications[0]).toBe("Limit reset, 1 session resumed: Pixel.");
    // aynı limit kaydına ikinci kez gitmez (yoklama aralığı dolana dek)
    hour += 60_000;
    expect(b.tick()).toEqual([]);
  });

  it("boştaki (limitte olmayan) oturum uyandırılmaz", () => {
    records.calisan2 = [prompt("2026-12-02T00:50:00Z"), answer("2026-12-02T00:55:00Z")];
    list = () => [session("calisan2", "Byte")];
    hour = Date.parse("2026-12-02T09:00:00Z");
    expect(watcher().tick()).toEqual([]);
    expect(sent).toEqual([]);
    expect(notifications).toEqual([]);
  });

  it("meşgul oturuma gönderilmez, boşalınca gider", () => {
    records.calisan1 = [L("2026-12-02T01:00:00Z")];
    busy.add("calisan1");
    list = () => [session("calisan1", "Pixel")];
    const b = watcher();
    hour = Date.parse("2026-12-02T02:00:00Z");
    expect(b.tick()).toEqual([]);
    busy.clear();
    expect(b.tick()).toEqual(["calisan1"]);
  });

  it("gönderim yine limite çarparsa yeni saati bekler, döngüye girmez; devam edince kayıt düşer", () => {
    records.calisan1 = [L("2026-12-02T01:00:00Z")];
    list = () => [session("calisan1", "Pixel")];
    const b = watcher();
    hour = Date.parse("2026-12-02T01:35:00Z");
    expect(b.tick()).toEqual(["calisan1"]);
    // devam mesajı yine limite çarptı: yeni saat 06:30 TSİ (03:30Z)
    records.calisan1.push(
      prompt("2026-12-02T01:35:01Z", CONTINUE_TEXT),
      L("2026-12-02T01:35:02Z", "You've hit your weekly limit · resets 6:30am (Europe/Istanbul)"),
    );
    for (const min of [1, 15, 30, 60, 115]) {
      hour = Date.parse("2026-12-02T01:35:00Z") + min * 60_000;
      expect(b.tick()).toEqual([]);
    }
    const d = readLimit(join(dir, LIMIT_FILE))!;
    expect(d.bekleyenler[0]).toMatchObject({ sifirlanma: "2026-12-02T03:30:00.000Z", deneme: 1 });
    hour = Date.parse("2026-12-02T03:35:00Z");
    expect(b.tick()).toEqual(["calisan1"]);
    expect(sent).toHaveLength(2);
    // bu kez başarılı: model cevabı → kayıt düşer, bir daha gitmez
    records.calisan1.push(
      prompt("2026-12-02T03:35:01Z", CONTINUE_TEXT),
      answer("2026-12-02T03:35:05Z"),
    );
    hour += 60 * 60_000;
    expect(b.tick()).toEqual([]);
    expect(readLimit(join(dir, LIMIT_FILE))!.bekleyenler).toEqual([]);
    expect(sent).toHaveLength(2);
  });

  it("saat çıkarılamazsa 15 dk'da bir yoklar, ilk başarılı turdan sonra durur", () => {
    records.calisan1 = [L("2026-12-02T01:00:00Z", "You've hit your usage limit")];
    list = () => [session("calisan1", "Pixel")];
    const b = watcher();
    hour = Date.parse("2026-12-02T01:14:59Z");
    expect(b.tick()).toEqual([]);
    hour = Date.parse("2026-12-02T01:15:00Z");
    expect(b.tick()).toEqual(["calisan1"]);
    records.calisan1.push(
      prompt("2026-12-02T01:15:01Z", CONTINUE_TEXT),
      L("2026-12-02T01:15:02Z", "You've hit your usage limit"),
    );
    hour = Date.parse("2026-12-02T01:29:00Z");
    expect(b.tick()).toEqual([]);
    hour = Date.parse("2026-12-02T01:30:03Z");
    expect(b.tick()).toEqual(["calisan1"]);
    records.calisan1.push(
      prompt("2026-12-02T01:30:04Z", CONTINUE_TEXT),
      answer("2026-12-02T01:30:09Z"),
    );
    hour = Date.parse("2026-12-02T03:00:00Z");
    expect(b.tick()).toEqual([]);
    expect(sent).toHaveLength(2);
  });

  it("yeniden başlatmada kayıt korunur: aynı limite ikinci mesaj gitmez", () => {
    records.calisan1 = [L("2026-12-02T01:00:00Z")];
    list = () => [session("calisan1", "Pixel")];
    hour = Date.parse("2026-12-02T01:36:00Z");
    expect(watcher().tick()).toEqual(["calisan1"]);
    hour += 5 * 60_000;
    expect(watcher().tick()).toEqual([]);
    expect(readLimit(join(dir, LIMIT_FILE))!.bekleyenler[0]!.deneme).toBe(1);
  });

  it("oturum yenilenince (yeni sid) eski limit kaydı düşer", () => {
    records.calisan1 = [L("2026-12-02T01:00:00Z")];
    list = () => [session("calisan1", "Pixel")];
    const b = watcher();
    b.tick();
    records.yeni = [prompt("2026-12-02T01:05:00Z")];
    list = () => [{ ...session("calisan1", "Pixel"), sid: "yeni", dosya: write("yeni") }];
    b.tick();
    expect(readLimit(join(dir, LIMIT_FILE))!.bekleyenler).toEqual([]);
  });

  it("genel koordinatör de limitteyse özet kendi devam mesajına eklenir, ayrı bildirim gitmez", () => {
    records.calisan1 = [L("2026-12-02T01:00:00Z")];
    records.calisan2 = [L("2026-12-02T01:00:05Z")];
    records.koordinator = [L("2026-12-02T01:00:10Z")];
    list = () => [
      session("koordinator", "Koordinatör", true),
      session("calisan1", "Pixel"),
      session("calisan2", "Byte"),
    ];
    hour = Date.parse("2026-12-02T01:35:00Z");
    expect(watcher().tick()).toEqual(["calisan1", "calisan2", "koordinator"]);
    expect(notifications).toEqual([]);
    expect(sent.at(-1)).toEqual({
      id: "koordinator",
      metin: `${CONTINUE_TEXT}\nLimit reset, 3 sessions resumed: Pixel, Byte, Koordinatör.`,
    });
  });

  it("gönderilemeyen oturum sayılmaz, sonraki tikte yeniden denenir", () => {
    records.calisan1 = [L("2026-12-02T01:00:00Z")];
    let ok = false;
    list = () => [{ ...session("calisan1", "Pixel"), gonder: () => ok }];
    const b = watcher();
    hour = Date.parse("2026-12-02T01:35:00Z");
    expect(b.tick()).toEqual([]);
    expect(notifications).toEqual([]);
    ok = true;
    expect(b.tick()).toEqual(["calisan1"]);
  });
});

describe("ekipLimitOturumlari", () => {
  it("açık çalışanlar ve kayıtlı koordinatörler; kapalı terminal yok, koordinatöre [Sistem] öneki gitmez", () => {
    const outgoing: string[] = [];
    const o = teamLimitSessions({
      oturumlar: () => ({
        calisan1: "a",
        calisan2: "b",
        koordinator: "k",
        "koordinator@robot-projesi": "r",
        diger: "x",
      }),
      recordPath: (id, sid) => `${id}/${sid}`,
      members: () => [
        { id: "calisan1", open: true, busy: false },
        { id: "calisan2", open: false, busy: false },
        { id: "calisan3", open: true, busy: true },
      ],
      sendToMember: (id, m) => (outgoing.push(`${id}:${m}`), true),
      coordinator: (a) => ({
        busy: a !== "koordinator",
        notify: (m) => (outgoing.push(`${a}:${m}`), true),
      }),
      name: (id) => id.toUpperCase(),
    });
    expect(o.map((x) => [x.id, x.sid, x.dosya, x.busy, !!x.summaryTakes])).toEqual([
      ["calisan1", "a", "calisan1/a", false, false],
      ["calisan3", null, null, true, false],
      ["koordinator", "k", "koordinator/k", false, true],
      ["koordinator@robot-projesi", "r", "koordinator@robot-projesi/r", true, false],
    ]);
    o[0]!.gonder(CONTINUE_TEXT);
    o[2]!.gonder(CONTINUE_TEXT);
    expect(outgoing).toEqual([
      `calisan1:${CONTINUE_TEXT}`,
      "koordinator:The usage limit has reset; continue where you left off.",
    ]);
  });
});

describe("limitMetni (ekip durum)", () => {
  it("bekleyenleri ve sıfırlanma saatini TSİ ile gösterir", () => {
    const now = Date.parse("2026-12-02T01:10:00Z");
    const m = limitText(
      {
        surum: 1,
        guncellendi: "2026-12-02T01:10:00Z",
        bekleyenler: [
          {
            id: "calisan1",
            ad: "Pixel",
            sid: "s",
            record: "2026-12-02T01:00:00.000Z",
            sifirlanma: "2026-12-02T04:30:00.000Z",
            metin: "",
            algilandi: "2026-12-02T01:00:00.000Z",
            deneme: 0,
          },
          {
            id: "koordinator",
            ad: "Koordinatör",
            sid: "k",
            record: "2026-12-02T01:00:00.000Z",
            sifirlanma: null,
            metin: "",
            algilandi: "2026-12-02T01:00:00.000Z",
            deneme: 0,
          },
        ],
      },
      now,
    )!;
    expect(m).toContain("Sessions waiting on the limit:");
    expect(m).toContain(
      "- Pixel (@calisan1): resets 02/12/2026, 07:30 · continue message 02/12/2026, 07:35",
    );
    expect(m).toContain(
      "- Koordinatör (@koordinator): reset time unknown · continue message 02/12/2026, 04:15",
    );
    expect(limitText(null)).toBeNull();
    expect(limitText({ surum: 1, guncellendi: "", bekleyenler: [] }, now)).toBeNull();
  });
});

describe("uçtan uca: gerçek limit kaydı → bekleme → devam mesajı", () => {
  let root: string;
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("oturumlar.json + ~/.claude/projects düzeni, gerçek bulucu ve dosya kaydıyla", () => {
    root = mkdtempSync(join(tmpdir(), "limit-uctan-"));
    const stateDir = join(root, "ekip");
    const projects = join(root, "projects");
    const cwd = "C:\\workspace";
    const sid = "09739a9f-3042-4fa4-b853-5e24a9472599";
    mkdirSync(stateDir, { recursive: true });
    mkdirSync(join(projects, cwd.replace(/[^a-zA-Z0-9]/g, "-")), { recursive: true });
    const recordPath = join(projects, cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${sid}.jsonl`);
    writeFileSync(recordPath, `${ATLIMIT.join("\n")}\n`);
    writeFileSync(
      join(stateDir, "oturumlar.json"),
      JSON.stringify({ calisan4: sid, koordinator: "yok" }),
    );

    let hour = Date.parse("2026-11-02T17:16:40Z");
    const outgoing: string[] = [];
    const summary: string[] = [];
    const finders = new Map<string, SessionFileFinder>();
    const setup = () =>
      new LimitWatcher({
        dosya: join(stateDir, LIMIT_FILE),
        oturumlar: () =>
          teamLimitSessions({
            oturumlar: () => readSessions(stateDir),
            recordPath: (id, s) => {
              let b = finders.get(id);
              if (!b) finders.set(id, (b = new SessionFileFinder(cwd, projects)));
              return b.yol(s, hour);
            },
            members: () => [
              {
                id: "calisan4",
                open: true,
                busy: sessionSummary(readFileSync(recordPath, "utf8").split("\n")).kind !== null,
              },
            ],
            sendToMember: (id, m) => (outgoing.push(`${id}: ${m}`), true),
            coordinator: () => ({ busy: false, notify: () => true }),
            name: (id) => (id === "calisan4" ? "Luna" : "Koordinatör"),
          }),
        notify: (m) => summary.push(m),
        log,
        now: () => hour,
      });

    // 1) algılama: kalıcı kayıt, sıfırlanma 20:30 TSİ
    const b = setup();
    expect(b.tick()).toEqual([]);
    const d = readLimit(join(stateDir, LIMIT_FILE))!;
    expect(d.bekleyenler).toHaveLength(1);
    expect(d.bekleyenler[0]).toMatchObject({
      id: "calisan4",
      ad: "Luna",
      sid,
      sifirlanma: "2026-11-02T17:30:00.000Z",
    });
    expect(limitText(d, hour)).toContain(
      "Luna (@calisan4): resets 02/11/2026, 20:30 · continue message 02/11/2026, 20:35",
    );

    // 2) bekleme: sıfırlanmada ve payın içinde gitmez; koordinatör yeniden başlasa da kayıt kalır
    hour = Date.parse("2026-11-02T17:30:00Z");
    expect(b.tick()).toEqual([]);
    hour = Date.parse("2026-11-02T17:34:30Z");
    expect(setup().tick()).toEqual([]);

    // 3) devam: pay dolunca tek mesaj + koordinatöre özet
    const b2 = setup();
    hour = Date.parse("2026-11-02T17:35:00Z");
    expect(b2.tick()).toEqual(["calisan4"]);
    expect(outgoing).toEqual([`calisan4: ${CONTINUE_TEXT}`]);
    expect(summary).toEqual(["Limit reset, 1 session resumed: Luna."]);
    hour += 60_000;
    expect(b2.tick()).toEqual([]);

    // 4) oturum devam etti (gerçek devam kayıtları): bekleyen düşer, başka mesaj gitmez
    appendFileSync(recordPath, `${EXAMPLE.slice(16).join("\n")}\n`);
    hour += 60_000;
    expect(b2.tick()).toEqual([]);
    const last = readLimit(join(stateDir, LIMIT_FILE))!;
    expect(last.bekleyenler).toEqual([]);
    expect(last.sonDevam).toEqual({ zaman: "2026-11-02T17:35:00.000Z", oturumlar: ["Luna"] });
    expect(outgoing).toHaveLength(1);
  });

  it("Claude Code sıfırlanınca kendisi devam ederse (pay içinde) mesaj gitmez", () => {
    root = mkdtempSync(join(tmpdir(), "limit-uctan-"));
    const path = join(root, "k.jsonl");
    writeFileSync(path, `${ATLIMIT.join("\n")}\n`);
    let hour = Date.parse("2026-11-02T17:20:00Z");
    const outgoing: string[] = [];
    const b = new LimitWatcher({
      dosya: join(root, LIMIT_FILE),
      oturumlar: () => [
        {
          id: "calisan4",
          ad: "Luna",
          sid: "s",
          dosya: path,
          busy: false,
          gonder: (m) => (outgoing.push(m), true),
        },
      ],
      notify: () => {},
      log,
      now: () => hour,
    });
    b.tick();
    // 20:31 TSİ: Claude Code'un kendi devamı kayda düştü
    appendFileSync(path, `${EXAMPLE.slice(16).join("\n")}\n`);
    hour = Date.parse("2026-11-02T17:40:00Z");
    expect(b.tick()).toEqual([]);
    expect(outgoing).toEqual([]);
  });
});
