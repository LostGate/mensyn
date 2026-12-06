import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  chatMessages,
  listQueue,
  suggestionStart,
  openDatabase,
  projects,
  queueItems,
  settings,
  logSummaries,
  topicClose,
  focusSignalSummaryWrite,
  summaryTrace,
  listChatItems,
  lastLogSummary,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { PREFERENCES_KEY, USAGE_SNAPSHOT_KEY } from "@workspace/shared";
import {
  LogSummarizer,
  resolveAnswer,
  shortenStatus,
  userLines,
  isSummaryTime,
  profilePriority,
  projectOrder,
  simplify,
  type SummaryRaw,
} from "./daily-summary";
import type { Logger } from "./logger";
import { notificationKind, payloadFor } from "./push";

const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;

const PROFILE = `# Profil
- Öncelik (2026-10-19): 1) Sample Robotics / robot kol (donanım + Studio uygulaması + site), 2) Workspace, 3) Roblox oyunu (oyun-projesi), 4) Video Lab (video hattı, süren), 5) gelecek mühendislik projeleri.
- Bırakılanlar (yeniden önerme): kişisel pano, eski-site, borsa aracı, bahçe oyunu (silindi, 2026-10-19), Uzay Oyunu (stake-oyun içindeki oyun, 2026-10-22). Rafta: yeni-proje (2026-10-19; Ali açmadıkça çalışma). Teknofest Tower ekip dışında.
- **yeni-proje (rafta):** koyu zemin + turuncu.
`;

const PROJECTS = [
  { slug: "cad-projesi", name: "CAD Project", repoPath: "C:/p/cad-projesi", category: "aktif", priority: 7 },
  {
    slug: "video-projesi",
    name: "Video Lab",
    repoPath: "C:/p/video-deposu",
    category: "aktif",
    priority: 3,
  },
  {
    slug: "oyun-projesi",
    name: "Cargo Drop",
    repoPath: "C:/p/oyun-projesi",
    category: "aktif",
    priority: 5,
  },
  {
    slug: "workspace",
    name: "Workspace",
    repoPath: "C:/Workspace/sistem",
    category: "aktif",
    priority: 2,
  },
  {
    slug: "robot-projesi",
    name: "Sample Robotics",
    repoPath: "C:/p/robot-projesi",
    category: "aktif",
    priority: 1,
  },
  {
    slug: "yeni-proje",
    name: "yeni-proje",
    repoPath: "C:/p/yeni-proje",
    category: "aktif",
    priority: 4,
  },
  { slug: "eski", name: "Eski", repoPath: "C:/p/eski", category: "kapali", priority: 9 },
];

describe("profil önceliği", () => {
  it("projeleri profildeki sıraya dizer, raftakini ve kapalıyı çıkarır", () => {
    const o = profilePriority(PROFILE);
    expect(o.sira).toHaveLength(5);
    expect(o.outside).toContain("yeni-proje");
    expect(o.outside).toContain("eski-site");
    expect(projectOrder(PROJECTS, o).map((p) => p.slug)).toEqual([
      "robot-projesi",
      "workspace",
      "oyun-projesi",
      "video-projesi",
      "cad-projesi",
    ]);
  });
});

describe("durum notu", () => {
  it("otomatik görev bloğunu atar, uzun notun başını ve sonunu tutar", () => {
    const long = `# Durum\n<!-- workspace:gorevler -->\nESKİ\n<!-- /workspace:gorevler -->\n${"a".repeat(6000)}\nSON SATIR`;
    const k = shortenStatus(long);
    expect(k).not.toContain("ESKİ");
    expect(k).toContain("# Durum");
    expect(k.endsWith("SON SATIR")).toBe(true);
    expect(k.length).toBeLessThan(5000);
  });
  it("Ali'de kalan satırları seçer", () => {
    const s = userLines(
      "- Sıradaki: Ali planet setini basıp elle döndürsün\n- F3 bitti\n- Ali onayı bekleniyor",
    );
    expect(s).toEqual([
      "Sıradaki: Ali planet setini basıp elle döndürsün",
      "Ali onayı bekleniyor",
    ]);
  });
});

describe("model cevabı", () => {
  const raw: SummaryRaw = {
    tarih: "2026-11-16",
    projeler: projectOrder(PROJECTS, profilePriority(PROFILE)).map((p) => ({
      ...p,
      durum: "",
      userLines: [],
    })),
    bitenler: [],
    approvals: [],
    openTasks: [],
    odak: null,
    closed: [],
    previousPending: [],
  };
  const suggestion = (project: string, title: string) => ({
    proje: project,
    baslik: title,
    fayda: "Fayda",
    buyukluk: "kucuk",
    gorev: "Görev",
  });

  it("geçersiz projeyi atar, öncelik sırasına dizer, en çok 3 öneri ve proje başına 2", () => {
    const c = resolveAnswer(
      JSON.stringify({
        bitenler: ["Workspace: sohbet hızlandı (a1b2c3d, 42/42 geçti)"],
        bekleyenler: [{ metin: "Planet setini bas", proje: "cad-projesi" }],
        oneriler: [
          suggestion("video-projesi", "T"),
          suggestion("yeni-proje", "Raf"),
          suggestion("robot-projesi", "R1"),
          suggestion("robot-projesi", "R2"),
          suggestion("robot-projesi", "R3"),
          suggestion("workspace", "W"),
        ],
      }),
      raw,
    )!;
    expect(c.oneriler.map((o) => o.title)).toEqual(["R1", "R2", "W"]);
    expect(c.oneriler[0]!.task).toBe("[Daily summary suggestion · Sample Robotics] Görev");
    expect(c.bitenler).toEqual(["Workspace: sohbet hızlandı"]);
    expect(c.bekleyenler).toEqual([{ text: "Planet setini bas", source: "CAD Project" }]);
  });

  it("bozuk cevapta null", () => {
    expect(resolveAnswer("JSON değil", raw)).toBeNull();
    expect(resolveAnswer(null, raw)).toBeNull();
  });

  it("sade dil: commit numarası, test sayısı ve dosya yolu çıkar", () => {
    expect(simplify("Kart birleşti 9f3e2a1 (657/657 geçti) apps/web/x.tsx")).toBe("Kart birleşti");
  });
});

describe("GunlukOzetci", () => {
  let dir: string;
  let db: Db;
  let close: () => void;

  const summarizer = (answer: string | null) =>
    new LogSummarizer({
      db,
      profil: join(dir, "profil.md"),
      sorgu: async () => answer,
      log,
    });

  const writeStatus = (text: string) =>
    writeFileSync(join(dir, "robot-projesi", ".hafiza", "durum.md"), text);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "gunluk-ozet-"));
    writeFileSync(join(dir, "profil.md"), PROFILE);
    const repo = join(dir, "robot-projesi");
    mkdirSync(join(repo, ".hafiza"), { recursive: true });
    writeFileSync(join(repo, ".hafiza", "durum.md"), "# Durum\n- Açık: servo notu yazılacak");
    const o = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = o.db;
    close = () => o.sqlite.close();
    db.insert(projects)
      .values({
        slug: "robot-projesi",
        name: "Sample Robotics",
        repoPath: repo,
        category: "aktif",
        priority: 1,
      })
      .run();
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const ANSWER = JSON.stringify({
    bitenler: [],
    bekleyenler: [],
    oneriler: [
      {
        proje: "robot-projesi",
        baslik: "Servo notunu yaz",
        fayda: "Kurulum hızlanır",
        buyukluk: "kucuk",
        gorev: "Servo notunu yaz.",
      },
    ],
  });

  it("12:00'den önce yazmaz; sonra günde bir kez yazar, kart + telefon bildirimi", async () => {
    const o = summarizer(ANSWER);
    expect(await o.tick(new Date("2026-11-16T11:59:00+03:00"))).toBeNull();
    expect(await o.tick(new Date("2026-11-16T12:00:00+03:00"))).toBe("yazildi");
    expect(await o.tick(new Date("2026-11-16T15:00:00+03:00"))).toBeNull();
    const card = lastLogSummary(db)!;
    expect(card.id).toBe("gunluk-ozet-2026-11-16");
    expect(card.summary.suggestions[0]).toMatchObject({
      projectName: "Sample Robotics",
      status: "bekliyor",
    });
    expect(card.summary.finished).toEqual([]);
    expect(logSummaries(db).map((y) => y.id)).toEqual(["gunluk-ozet-2026-11-16"]);
    // Kart sohbete düşmez (Toplantı > Günlük özet sekmesinde); bildirim o sekmeyi açar.
    expect(listChatItems(db, 50, null)).toEqual([]);
    const b = db.select().from(chatMessages).all();
    expect(b).toHaveLength(1);
    expect(notificationKind(b[0]!.content, [])).toBe("ozet");
    expect(payloadFor(b[0]!.content, [], 1)).toMatchObject({
      title: "Günlük özet",
      body: "1 suggestion(s) · Sample Robotics: Servo notunu yaz",
      url: "/toplanti?sekme=ozet",
    });
  });

  it("makine öğlen kapalıysa açılınca (akşam) bir kez yazar; ertesi gün eski kart kapanır", async () => {
    const o = summarizer(ANSWER);
    expect(await o.tick(new Date("2026-11-16T19:30:00+03:00"))).toBe("yazildi");
    writeStatus("# Durum\n- Açık: servo notu yazılacak\n- Açık: kablo şeması çizilecek");
    expect(await o.tick(new Date("2026-11-17T12:05:00+03:00"))).toBe("yazildi");
    expect(logSummaries(db).map((y) => [y.id, y.summary.stale ?? false])).toEqual([
      ["gunluk-ozet-2026-11-17", false],
      ["gunluk-ozet-2026-11-16", true],
    ]);
  });

  it("değişen bir şey yoksa model çağrılmaz ve yeni kart çıkmaz; gün içinde değişirse yazılır", async () => {
    let call = 0;
    const o = new LogSummarizer({
      db,
      profil: join(dir, "profil.md"),
      sorgu: async () => {
        call++;
        return ANSWER;
      },
      log,
    });
    expect(await o.tick(new Date("2026-11-16T12:00:00+03:00"))).toBe("yazildi");
    expect(call).toBe(1);
    // Ertesi gün girdi aynı: çağrı yok, bildirim yok, dünkü kart geçerli (Başlat çalışır).
    expect(await o.tick(new Date("2026-11-17T12:00:00+03:00"))).toBe("degisiklik-yok");
    expect(await o.tick(new Date("2026-11-17T12:01:00+03:00"))).toBeNull();
    expect(call).toBe(1);
    expect(logSummaries(db).map((y) => [y.id, y.summary.stale ?? false])).toEqual([
      ["gunluk-ozet-2026-11-16", false],
    ]);
    expect(db.select().from(chatMessages).all()).toHaveLength(1);
    expect(summaryTrace(db)?.noChange).toBe("2026-11-17");
    // Aynı gün öğleden sonra durum notu değişti: özet o gün yazılır.
    writeStatus("# Durum\n- Açık: yeni iş çıktı");
    expect(await o.tick(new Date("2026-11-17T15:00:00+03:00"))).toBe("yazildi");
    expect(call).toBe(2);
    expect(lastLogSummary(db)!.id).toBe("gunluk-ozet-2026-11-17");
  });

  it("model cevap vermediyse ertesi gün girdi aynı olsa da yeniden denenir", async () => {
    await summarizer(null).tick(new Date("2026-11-16T12:00:00+03:00"));
    expect(await summarizer(ANSWER).tick(new Date("2026-11-17T12:00:00+03:00"))).toBe("yazildi");
    expect(lastLogSummary(db)!.summary.suggestions).toHaveLength(1);
  });

  it("biten konu geri gelmez: kapatılan bekleyen ve öneri model yeniden yazsa da kartta çıkmaz", async () => {
    const answer = (bekleyen: string) =>
      JSON.stringify({
        bitenler: [],
        bekleyenler: [
          { metin: bekleyen, proje: "robot-projesi" },
          { metin: "Logo rengini seçmeniz bekleniyor", proje: "robot-projesi" },
        ],
        oneriler: JSON.parse(ANSWER).oneriler,
      });
    await summarizer(answer("Motor sürücü testini basıp denemeniz bekleniyor")).tick(
      new Date("2026-11-16T12:00:00+03:00"),
    );
    expect(lastLogSummary(db)!.summary.pending).toHaveLength(2);
    // Ali: "bitti, bir daha gösterme" + öneriyi de istemiyor.
    topicClose(db, {
      kind: "not",
      text: "Motor sürücü testini basıp denemeniz bekleniyor",
      source: "Sample Robotics",
    });
    topicClose(db, { kind: "oneri", text: "Sample Robotics: Servo notunu yaz", source: "Sample Robotics" });
    writeStatus("# Durum\n- Açık: servo notu yazılacak\n- Ali motor testini basıp denesin");
    const prompts: string[] = [];
    const o = new LogSummarizer({
      db,
      profil: join(dir, "profil.md"),
      sorgu: async (prompt) => {
        prompts.push(prompt);
        // Model aynı konuyu başka cümleyle yeniden yazıyor.
        return answer("Motor sürücüsü testini denemeniz gerekiyor");
      },
      log,
    });
    expect(await o.tick(new Date("2026-11-17T12:00:00+03:00"))).toBe("yazildi");
    const card = lastLogSummary(db)!;
    expect(card.summary.pending.map((b) => b.text)).toEqual(["Logo rengini seçmeniz bekleniyor"]);
    expect(card.summary.suggestions).toEqual([]);
    // Model de bilgilendirilir: kapananlar ve dünden açık kalan (aynı cümleyle yazsın diye).
    expect(prompts[0]).toContain("- Motor sürücü testini basıp denemeniz bekleniyor");
    expect(prompts[0]).toMatch(
      /Waiting items still open in the previous summary[^\n]*\n- Logo rengini seçmeniz bekleniyor/,
    );
  });

  it("odak projesi başa alınır; gün içinde odak değişince özet bir kez tazelenir (bildirimsiz)", async () => {
    db.insert(projects)
      .values({
        slug: "workspace",
        name: "Workspace",
        repoPath: join(dir, "ws"),
        category: "aktif",
        priority: 2,
      })
      .run();
    const signal = (project: string) =>
      focusSignalSummaryWrite(db, {
        time: "",
        candidates: [{ project: project, name: project, score: 5, topic: null }],
        projects: [
          { project: "robot-projesi", name: "Sample Robotics" },
          { project: "workspace", name: "Workspace" },
        ],
      });
    signal("workspace");
    const prompts: string[] = [];
    const o = new LogSummarizer({
      db,
      profil: join(dir, "profil.md"),
      sorgu: async (prompt) => {
        prompts.push(prompt);
        return ANSWER;
      },
      log,
    });
    expect(await o.tick(new Date("2026-11-16T09:00:00+03:00"))).toBeNull();
    expect(await o.tick(new Date("2026-11-16T12:00:00+03:00"))).toBe("yazildi");
    expect(lastLogSummary(db)!.summary.focus).toBe("Workspace");
    expect(prompts[0]).toContain("### 1. Workspace");
    expect(prompts[0]).toContain("Ali is currently concentrating on the Workspace project");
    suggestionStart(db, "gunluk-ozet-2026-11-16", "o1", new Date("2026-11-16T12:30:00+03:00"));

    signal("robot-projesi");
    // Aralık dolmadan tazelenmez.
    expect(await o.tick(new Date("2026-11-16T13:00:00+03:00"))).toBeNull();
    expect(await o.tick(new Date("2026-11-16T16:30:00+03:00"))).toBe("tazelendi");
    const card = lastLogSummary(db)!;
    expect(card.summary.focus).toBe("Sample Robotics");
    // Başlatılan öneri kartta kalır; aynı iş ikinci kez önerilmez.
    expect(card.summary.suggestions.map((x) => x.status)).toEqual(["baslatildi"]);
    expect(db.select().from(chatMessages).all()).toHaveLength(1);
    // Günde en çok iki çağrı.
    signal("workspace");
    expect(await o.tick(new Date("2026-11-16T22:00:00+03:00"))).toBeNull();
    expect(prompts).toHaveLength(2);
  });

  it("durum notunda bitmiş işaretli Ali satırı bekleyen sayılmaz", () => {
    const m = userLines(
      [
        "- Ali motor testini basıp denesin",
        "- [x] Ali onayı: logo rengi",
        "- Ali kararı bekleniyordu: renk seçimi ✓",
        "- ~~Ali yüklesin: sürücü~~",
        "- Ali onayı alındı, bitti.",
        "- Ali onayladı: ana sayfa",
        "- Ali tamamlanınca dönüp yorum yazacak",
      ].join("\n"),
    );
    expect(m).toEqual([
      "Ali motor testini basıp denesin",
      "Ali tamamlanınca dönüp yorum yazacak",
    ]);
  });

  it("ayar kapalıysa yazmaz; saat ayarına uyar", () => {
    const write = (p: object) =>
      db
        .insert(settings)
        .values({ key: PREFERENCES_KEY, value: JSON.stringify(p) })
        .onConflictDoUpdate({ target: settings.key, set: { value: JSON.stringify(p) } })
        .run();
    write({ dailySummary: false });
    expect(isSummaryTime(db, new Date("2026-11-16T13:00:00+03:00"))).toBe(false);
    write({ gunluk_ozet_saati: "14:00" }); // eski alan adı da okunur
    expect(isSummaryTime(db, new Date("2026-11-16T13:00:00+03:00"))).toBe(false);
    expect(isSummaryTime(db, new Date("2026-11-16T14:00:00+03:00"))).toBe(true);
  });

  it("model cevap vermezse öneri yok, kart yine düşer ve nedenini yazar", async () => {
    await summarizer(null).tick(new Date("2026-11-16T12:00:00+03:00"));
    const card = lastLogSummary(db)!;
    expect(card.summary.suggestions).toEqual([]);
    expect(card.summary.warning).toMatch(/could not be prepared/);
  });

  it("uçtan uca: Başlat kuyruğa ekler; pay dolunca kart pasifleşir", async () => {
    const now = new Date("2026-11-16T12:00:00+03:00");
    const snap = (week: number) =>
      JSON.stringify({
        fetchedAt: now.toISOString(),
        subscription: "max",
        session: null,
        week: { utilization: week, resetsAt: "2026-11-21T14:00:00Z" },
      });
    db.insert(settings)
      .values({ key: USAGE_SNAPSHOT_KEY, value: snap(30) })
      .run();
    const o = summarizer(ANSWER);
    await o.tick(now);
    const r = suggestionStart(db, "gunluk-ozet-2026-11-16", "o1", now);
    expect(r.ok).toBe(true);
    const q = listQueue(db);
    expect(q[0]).toMatchObject({ projectId: "robot-projesi", status: "bekliyor" });
    expect(q[0]!.text).toContain("Servo notunu yaz.");

    // iş çalışırken haftalık kullanım 30 → 52: dakikalık tick kartı dolu bütçeyle günceller
    db.update(queueItems).set({ status: "suruyor" }).run();
    await o.tick(now);
    db.update(settings)
      .set({ value: snap(52) })
      .where(eq(settings.key, USAGE_SNAPSHOT_KEY))
      .run();
    await o.tick(now);
    expect(lastLogSummary(db)?.summary.budget).toEqual({ used: 22, limit: 20, full: true });
  });
});
