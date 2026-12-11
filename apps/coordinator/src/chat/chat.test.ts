// Sohbet (ana ekran): model çağrısı olmadan, sahte konuşma çalıştırıcısı ve geçici veritabanıyla.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asc, eq } from "drizzle-orm";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  approvals,
  chatMessages,
  openDatabase,
  projects,
  questions,
  settings,
  taskCommands,
  tasks,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { CHAT_PERMISSION_KEY_PREFIX, type ChatAction, type Env } from "@workspace/shared";
import { QuotaExceededError } from "../claude/client";
import type { ConversationOptions, ConversationResult } from "../claude/conversation";
import { createApproval, createQuestion, logEvent, transitionTask } from "../db/tasks";
import type { Context } from "../pipeline/context";
import { ChatService, ROTATE_CONTEXT_TOKENS, recoverChat } from "./chat";
import { createCoordinatorGate, judge } from "./gate";
import { postNotifications, progressNote } from "./notify";
import { chatToolHandlers } from "./tools";

interface Fixture {
  dir: string;
  db: Db;
  ctx: Context;
  close: () => void;
}

function setup(): Fixture {
  const dir = mkdtempSync(join(tmpdir(), "ws-chat-"));
  const opened = openDatabase({
    path: join(dir, "t.db"),
    migrationsFolder: defaultMigrationsFolder(),
  });
  opened.db
    .insert(projects)
    .values([
      {
        id: "p1",
        slug: "robot-projesi",
        name: "Robot Kolu",
        category: "aktif",
        priority: 1,
        repoPath: dir,
      },
      {
        id: "p2",
        slug: "workspace",
        name: "Workspace",
        category: "aktif",
        priority: 2,
        repoPath: dir,
      },
    ])
    .run();
  const env = {
    WORKSPACE_ROOT: dir,
    DB_PATH: join(dir, "t.db"),
    WORKTREE_DIR: join(dir, "wt"),
    LOG_DIR: dir,
    WEB_PORT: 4100,
    CLAUDE_AUTH: "subscription",
    MODEL_COORDINATOR: "",
    MODEL_WORKER: "",
    MAX_PARALLEL_TASKS: 2,
    QA_MAX_ATTEMPTS: 2,
    QUIET_HOURS: "00:00-08:00",
  } satisfies Env;
  return {
    dir,
    db: opened.db,
    ctx: { db: opened.db, env, log: pino({ level: "silent" }) },
    close: () => opened.sqlite.close(),
  };
}

const result = (text: string, extra: Partial<ConversationResult> = {}): ConversationResult => ({
  text,
  sessionId: "oturum-1",
  model: "m",
  contextTokens: 1000,
  inputTokens: 10,
  outputTokens: 5,
  costUsd: 0,
  durationMs: 1,
  numTurns: 1,
  ...extra,
});

function say(f: Fixture, content: string, projectId: string | null = null) {
  f.db
    .insert(chatMessages)
    .values({ role: "direktor", status: "bekliyor", content, projectId })
    .run();
}

function messages(f: Fixture) {
  return f.db.select().from(chatMessages).orderBy(asc(chatMessages.id)).all();
}

function addTask(f: Fixture, id: string, status: "yurutme" | "karar" | "netlestirme" = "yurutme") {
  f.db
    .insert(tasks)
    .values({ id, projectId: "p1", requestText: "x", title: "Redüktör raporu", status })
    .run();
}

describe("sohbet araçları", () => {
  let f: Fixture;
  let actions: ChatAction[];
  let h: ReturnType<typeof chatToolHandlers>;
  beforeEach(() => {
    f = setup();
    actions = [];
    h = chatToolHandlers({
      db: f.db,
      projectId: null,
      addAction: (a) => actions.push(a),
      outputsDir: join(f.dir, "ciktilar"),
    });
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("gorev_olustur: seçili proje yoksa 1. öncelikli projeye talep açar", async () => {
    const r = await h.gorevOlustur({ metin: "Tork hesabını güncelle" });
    expect(r.isError).toBeUndefined();
    const t = f.db.select().from(tasks).get()!;
    expect(t).toMatchObject({
      projectId: "p1",
      status: "talep",
      requestText: "Tork hesabını güncelle",
    });
    expect(actions).toEqual([{ kind: "gorev", taskId: t.id }]);
  });

  it("gorev_olustur: proje adıyla doğru projeye gider; bilinmeyen proje hata", async () => {
    await h.gorevOlustur({ metin: "Sohbet ekranına arama ekle", proje: "Workspace" });
    expect(f.db.select().from(tasks).get()!.projectId).toBe("p2");
    expect((await h.gorevOlustur({ metin: "x y z", proje: "yok" })).isError).toBe(true);
  });

  it("gorev_komut: duraklat komut satırı yazar; iptal yalnızca teyit kartı üretir", async () => {
    addTask(f, "abcdef12-0000-0000-0000-000000000000");
    await h.gorevKomut({ gorev: "abcdef12", komut: "duraklat" });
    expect(f.db.select().from(taskCommands).all()).toHaveLength(1);
    // önceki komut uygulanmadan ikinci komut reddedilir
    expect((await h.gorevKomut({ gorev: "abcdef12", komut: "devam" })).isError).toBe(true);

    await h.gorevKomut({ gorev: "abcdef12", komut: "iptal" });
    expect(f.db.select().from(taskCommands).all()).toHaveLength(1);
    expect(actions.at(-1)).toEqual({
      kind: "iptal_onayi",
      taskId: "abcdef12-0000-0000-0000-000000000000",
    });
  });

  it("gorev_komut: yönlendirme talimatsız reddedilir; kısa kimlik belirsizse hata", async () => {
    addTask(f, "abcd0001-0000-0000-0000-000000000000");
    addTask(f, "abcd0002-0000-0000-0000-000000000000");
    expect((await h.gorevKomut({ gorev: "abcd0001", komut: "yonlendir" })).isError).toBe(true);
    const amb = await h.gorevKomut({ gorev: "abcd", komut: "duraklat" });
    expect(amb.isError).toBe(true);
    expect(amb.content[0]!.text).toContain("ambiguous");
  });

  it("gorev_geri_bildirim: süren işte talimat, teslimde revize; görev takibe alınır", async () => {
    addTask(f, "gb000001-0000-0000-0000-000000000000", "yurutme");
    addTask(f, "gb000002-0000-0000-0000-000000000000", "karar");
    await h.geriBildirim({ gorev: "gb000001", geri_bildirim: "Testleri de yaz" });
    await h.geriBildirim({ gorev: "gb000002", geri_bildirim: "Başlık yanlış, düzelt" });
    const cmds = f.db.select().from(taskCommands).all();
    expect(cmds.map((c) => [c.taskId.slice(0, 8), c.kind, c.text])).toEqual([
      ["gb000001", "yonlendir", "Testleri de yaz"],
      ["gb000002", "revize", "Başlık yanlış, düzelt"],
    ]);
    expect(
      f.db
        .select()
        .from(tasks)
        .all()
        .every((t) => t.chatFollow),
    ).toBe(true);
    expect(actions.map((a) => a.kind)).toEqual(["komut", "komut"]);
  });

  it("onay_goster kararı değiştirmez, yalnızca kart ekler", async () => {
    addTask(f, "t0000001-0000-0000-0000-000000000000", "karar");
    const id = createApproval(f.db, "t0000001-0000-0000-0000-000000000000", "teslim", "Özet");
    await h.onayGoster({ onay: id.slice(0, 8) });
    expect(f.db.select().from(approvals).get()!.status).toBe("bekliyor");
    expect(actions).toEqual([{ kind: "onay", approvalId: id }]);
  });

  it("soru_cevapla cevabı kaydeder; ikinci kez cevaplanamaz", async () => {
    addTask(f, "t0000002-0000-0000-0000-000000000000", "netlestirme");
    const q = createQuestion(
      f.db,
      "t0000002-0000-0000-0000-000000000000",
      "Hangi motor?",
      [],
      false,
    );
    await h.soruCevapla({ soru: q, cevap: "NEMA 17" });
    expect(f.db.select().from(questions).get()).toMatchObject({
      status: "cevaplandi",
      answer: "NEMA 17",
    });
    expect((await h.soruCevapla({ soru: q, cevap: "x" })).isError).toBe(true);
  });

  it("dosyalari_goster: dosya varsa indirme kartı ekler, yoksa söyler", async () => {
    addTask(f, "t0000009-0000-0000-0000-000000000000", "karar");
    expect((await h.dosyalariGoster({ gorev: "t0000009" })).content[0]!.text).toContain(
      "no delivery files yet",
    );
    const dir = join(f.dir, "ciktilar", "t0000009-0000-0000-0000-000000000000");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "Rapor.pdf"), "pdf");
    const r = await h.dosyalariGoster({ gorev: "t0000009" });
    expect(r.content[0]!.text).toContain("Rapor.pdf");
    expect(actions).toEqual([{ kind: "dosyalar", taskId: "t0000009-0000-0000-0000-000000000000" }]);
  });

  it("durum bekleyenleri kısa kimlikleriyle listeler", async () => {
    addTask(f, "t0000003-0000-0000-0000-000000000000", "karar");
    createApproval(f.db, "t0000003-0000-0000-0000-000000000000", "plan", "Plan");
    const text = (await h.durum({})).content[0]!.text;
    expect(text).toContain("Waiting for approval (1)");
    expect(text).toContain("task t0000003");
  });
});

describe("koordinatör izin kapısı", () => {
  const root = join(tmpdir(), "kok");
  const dbFile = join(root, "veri", "workspace.db");
  const o = {
    root,
    cwd: root,
    forbidden: [dbFile],
    worktreeRoot: join(root, "veri", "worktrees"),
    selfRoot: join(root, "sistem"),
  };
  const v = (tool: string, input: Record<string, unknown>) => judge(tool, input, o).decision;

  it("kök altını okur; dışını, veritabanını, gizli dosyaları ve görev kopyalarını okumaz", () => {
    expect(v("Read", { file_path: join(root, "projeler", "a", ".hafiza", "durum.md") })).toBe(
      "allow",
    );
    expect(v("Read", { file_path: join(tmpdir(), "baska", "x.md") })).toBe("deny");
    expect(v("Read", { file_path: dbFile })).toBe("deny");
    expect(v("Read", { file_path: join(root, "sistem", ".env") })).toBe("deny");
    expect(v("Read", { file_path: join(root, "sistem", ".env.example") })).toBe("allow");
    expect(v("Read", { file_path: join(root, "x", "lease_private_key.txt") })).toBe("deny");
    expect(v("Read", { file_path: join(root, "veri", "worktrees", "t1", "a.ts") })).toBe("deny");
    expect(v("Grep", { pattern: "a", path: join(root, "..") })).toBe("deny");
  });

  it("projelerde yazar ve komut çalıştırır; sohbet araçları ve yapılacaklar listesi açık", () => {
    expect(v("Write", { file_path: join(root, "projeler", "a", "src", "x.ts") })).toBe("allow");
    expect(v("Edit", { file_path: "projeler/a/README.md" })).toBe("allow");
    expect(v("Bash", { command: "npm test" })).toBe("allow");
    expect(v("TodoWrite", { todos: [] })).toBe("allow");
    expect(v("mcp__sohbet__durum", {})).toBe("allow");
  });

  it("Workspace kodu, proje hafızası, push ve silme Direktör iznine düşer", () => {
    expect(v("Edit", { file_path: join(root, "sistem", "apps", "x.ts") })).toBe("ask");
    expect(v("Write", { file_path: join(root, "projeler", "a", ".hafiza", "notlar.md") })).toBe(
      "ask",
    );
    expect(v("Bash", { command: "git push origin main" })).toBe("ask");
    expect(v("Bash", { command: "rm -rf projeler/a/build" })).toBe("ask");
  });

  it("kök dışı yazma, veritabanı, kendini yeniden başlatma ve plan/alt ajan kapalı", () => {
    expect(v("Write", { file_path: join(tmpdir(), "masaustu", "a.txt") })).toBe("deny");
    expect(v("Write", { file_path: dbFile })).toBe("deny");
    expect(v("Write", { file_path: join(root, "depo", "kol", "a.stl") })).toBe("deny");
    expect(v("Bash", { command: "powershell -File scripts/update.ps1 -Onceki x" })).toBe("deny");
    for (const c of [
      "scripts/guncelle.ps1 -Onceki x",
      "scripts\\live-update.ps1 -Previous a -Target b",
      "scripts\\stop.ps1 -Only coordinator",
      "scripts/start.ps1 -Quiet",
      "scripts/autostart.ps1 -Remove",
    ])
      expect(v("Bash", { command: `powershell -File ${c}` }), c).toBe("deny");
    expect(v("Bash", { command: "sqlite3 veri/workspace.db .tables" })).toBe("deny");
    expect(v("Task", {})).toBe("deny");
  });

  it("izin kartı: Direktör izin verince araç çalışır, reddedince çalışmaz", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-izin-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const cards: ChatAction[] = [];
    const gate = createCoordinatorGate({ ...o, db: opened.db, addAction: (a) => cards.push(a) });
    const signal = new AbortController().signal;
    const answer = (value: string) =>
      setTimeout(() => {
        const card = cards.at(-1) as Extract<ChatAction, { kind: "izin" }>;
        opened.db
          .update(settings)
          .set({ value })
          .where(eq(settings.key, CHAT_PERMISSION_KEY_PREFIX + card.id))
          .run();
      }, 50);
    answer("izin");
    expect((await gate("Bash", { command: "git push" }, signal)).behavior).toBe("allow");
    expect(cards[0]).toMatchObject({ kind: "izin", action: "git push" });
    answer("ret");
    expect((await gate("Bash", { command: "git push" }, signal)).behavior).toBe("deny");
    opened.sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("sohbet bildirimleri", () => {
  let f: Fixture;
  beforeEach(() => {
    f = setup();
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("ilk çalıştırmada yalnızca imleci kurar, sonra yeni onay/soru/engeli yazar", async () => {
    addTask(f, "t0000004-0000-0000-0000-000000000000", "karar");
    createApproval(f.db, "t0000004-0000-0000-0000-000000000000", "teslim", "eski");
    expect(postNotifications(f.db, new Date().toISOString())).toBe(0);
    await new Promise((r) => setTimeout(r, 5)); // imleçle aynı milisaniyeye düşmesin

    const later = new Date(Date.now() + 60_000).toISOString();
    const a = createApproval(f.db, "t0000004-0000-0000-0000-000000000000", "kritik", "yeni");
    const q = createQuestion(f.db, "t0000004-0000-0000-0000-000000000000", "Soru?", [], true);
    addTask(f, "t0000005-0000-0000-0000-000000000000");
    const t5 = f.db
      .select()
      .from(tasks)
      .where(eq(tasks.id, "t0000005-0000-0000-0000-000000000000"))
      .get()!;
    transitionTask(f.db, t5, "engellendi", { message: "Derleme hatası" });

    expect(postNotifications(f.db, later)).toBe(3);
    const rows = messages(f);
    expect(rows.every((m) => m.role === "bildirim")).toBe(true);
    expect(rows.flatMap((m) => m.actions)).toEqual([
      { kind: "onay", approvalId: a },
      { kind: "soru", questionId: q },
      { kind: "gorev", taskId: "t0000005-0000-0000-0000-000000000000" },
    ]);
    expect(rows[0]!.content).toContain("Critical change");
    expect(postNotifications(f.db, later)).toBe(0);
  });

  it("yalnızca takip edilen görevin kısa ilerlemesi sohbete düşer", async () => {
    expect(postNotifications(f.db, new Date().toISOString())).toBe(0);
    await new Promise((r) => setTimeout(r, 5));
    const plan = [1, 2].map((step) => ({
      step,
      role: "software_engineer" as const,
      description: "x",
      estimatedMinutes: 1,
    }));
    for (const [id, follow] of [
      ["f0000001-0000-0000-0000-000000000000", true],
      ["f0000002-0000-0000-0000-000000000000", false],
    ] as const) {
      f.db
        .insert(tasks)
        .values({
          id,
          projectId: "p1",
          requestText: "x",
          title: "Rapor",
          status: "yurutme",
          plan,
          chatFollow: follow,
        })
        .run();
      logEvent(f.db, id, "log", "Adım 1 tamamlandı: giriş yazıldı");
      logEvent(f.db, id, "log", "Kalite kapıları geçti");
      logEvent(
        f.db,
        id,
        "not",
        "Komut uygulanamadı (revize): Bu iş geri alınmış; yeni görev açılmalı",
      );
    }
    expect(postNotifications(f.db, new Date(Date.now() + 60_000).toISOString())).toBe(2);
    expect(messages(f).map((m) => m.content)).toEqual([
      "Rapor — 1/2 steps done",
      "Rapor — feedback not applied: Bu iş geri alınmış; yeni görev açılmalı",
    ]);
  });
});

describe("sohbet servisi", () => {
  let f: Fixture;
  beforeEach(() => {
    f = setup();
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("bekleyen mesajları tek yanıtta cevaplar, oturumu saklar ve sürdürür", async () => {
    const calls: ConversationOptions[] = [];
    const service = new ChatService(f.ctx, async (o) => {
      calls.push(o);
      o.onText?.("Merhaba");
      return result("Merhaba, buradayım.");
    });
    say(f, "selam");
    say(f, "durum nedir", "p1");
    await service.tick();

    const rows = messages(f);
    expect(rows.filter((m) => m.role === "direktor").every((m) => m.status === "islendi")).toBe(
      true,
    );
    const reply = rows.find((m) => m.role === "koordinator")!;
    expect(reply).toMatchObject({ status: "tamam", content: "Merhaba, buradayım." });
    expect(calls[0]!.resume).toBeNull();
    expect(calls[0]!.prompt).toContain("selam");
    expect(calls[0]!.prompt).toContain("durum nedir");
    expect(calls[0]!.prompt).toContain("Robot Kolu");

    say(f, "devam");
    await service.tick();
    expect(calls[1]!.resume).toBe("oturum-1");
    expect(calls[1]!.prompt).not.toContain("<onceki_konusma>");
  });

  it("Direktör'ün ekleri tam yollarıyla koordinatöre verilir", async () => {
    const calls: ConversationOptions[] = [];
    const service = new ChatService(f.ctx, async (o) => {
      calls.push(o);
      return result("Baktım.");
    });
    f.db
      .insert(chatMessages)
      .values({
        role: "direktor",
        status: "bekliyor",
        content: "Bu lehim doğru mu?",
        actions: [
          {
            kind: "ek",
            name: "kart.jpg",
            path: "2026-09/ab12cd34-kart.jpg",
            size: 20480,
            mime: "image/jpeg",
          },
        ],
      })
      .run();
    await service.tick();
    expect(calls[0]!.prompt).toContain("<ekler>");
    expect(calls[0]!.prompt).toContain(join("yuklemeler", "2026-09", "ab12cd34-kart.jpg"));
    expect(calls[0]!.prompt).toContain("kart.jpg (image/jpeg, 20 KB)");
  });

  it("bağlam büyüyünce son mesajların özetiyle yeni oturuma geçer", async () => {
    const calls: ConversationOptions[] = [];
    const service = new ChatService(f.ctx, async (o) => {
      calls.push(o);
      return result("tamam", { contextTokens: ROTATE_CONTEXT_TOKENS + 1 });
    });
    say(f, "ilk mesaj");
    await service.tick();
    say(f, "ikinci mesaj");
    await service.tick();
    expect(calls[1]!.resume).toBeNull();
    expect(calls[1]!.prompt).toContain("<onceki_konusma>");
    expect(calls[1]!.prompt).toContain("ilk mesaj");
  });

  it("oturum sürdürülemezse yeni oturumla bir kez dener", async () => {
    f.db
      .insert(settings)
      .values({
        key: "sohbet_oturumu",
        value: JSON.stringify({ sessionId: "eski", contextTokens: 10 }),
      })
      .run();
    const calls: ConversationOptions[] = [];
    const service = new ChatService(f.ctx, async (o) => {
      calls.push(o);
      if (o.resume) throw new Error("No conversation found");
      return result("yeni oturum");
    });
    say(f, "selam");
    await service.tick();
    expect(calls.map((c) => c.resume)).toEqual(["eski", null]);
    expect(messages(f).at(-1)).toMatchObject({ status: "tamam", content: "yeni oturum" });
  });

  it("kota dolunca yanıtı hata olarak kapatır", async () => {
    const service = new ChatService(f.ctx, async () => {
      throw new QuotaExceededError("limit", null);
    });
    say(f, "selam");
    await service.tick();
    const reply = messages(f).at(-1)!;
    expect(reply.status).toBe("hata");
    expect(reply.content).toContain("usage limit");
  });

  it("Direktör durdurunca çağrı kesilir, yazılan kısım kalır", async () => {
    let release: () => void = () => {};
    const service = new ChatService(f.ctx, async (o) => {
      o.onText?.("Yarım");
      await new Promise<void>((resolve) => {
        release = resolve;
        o.abortController?.signal.addEventListener("abort", () => resolve());
      });
      throw new Error("aborted");
    });
    say(f, "uzun bir şey anlat");
    const running = service.tick();
    await new Promise((r) => setTimeout(r, 20));
    const reply = messages(f).at(-1)!;
    f.db
      .update(chatMessages)
      .set({ status: "durduruldu" })
      .where(eq(chatMessages.id, reply.id))
      .run();
    void service.tick();
    await running;
    release();
    expect(messages(f).at(-1)).toMatchObject({ status: "durduruldu", content: "Yarım" });
  });

  it("açılışta yarım kalan yanıt hataya çekilir", () => {
    f.db
      .insert(chatMessages)
      .values({ role: "koordinator", status: "yaziyor", content: "Yarım" })
      .run();
    expect(recoverChat(f.db)).toBe(1);
    expect(messages(f)[0]!.status).toBe("hata");
  });
});

describe("progressNote", () => {
  it("eski Türkçe ve yeni İngilizce olay metinlerini tanır", () => {
    expect(progressNote("Adım 2 tamamlandı: x", 4, "tr")).toBe("2/4 adım bitti");
    expect(progressNote("Step 2 completed: x", 4, "tr")).toBe("2/4 adım bitti");
    expect(progressNote("Step 2 completed: x", 4)).toBe("2/4 steps done");
    expect(progressNote("Fix completed: x", 4, "tr")).toBe("düzeltme bitti, kalite kontrolde");
    expect(progressNote("Command could not be applied (iptal): y", 4)).toBe(
      "feedback not applied: y",
    );
  });
});
