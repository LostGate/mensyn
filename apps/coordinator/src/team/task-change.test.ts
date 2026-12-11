// İş değişimi: koordinatörden (genel ya da proje) çalışana yeni iş giderken önceki iş bittiyse SDK kancası
// mesajı bekletir, çalışandan devir notu ister, oturumu yeni oturumla açar, sonra mesaj gider. Aynı işin
// devamında ([devam], DÜZELTME, kart revizesi, aynı konu) ve meşgul çalışanda sıfırlama yok.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  HookCallbackMatcher,
  Options,
  PreToolUseHookInput,
  SDKUserMessage,
  query as sdkQuery,
} from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { teamRoleList } from "@workspace/shared";
import type { Logger } from "../logger";
import { parseClientMessage } from "./terminal-server";
import {
  TaskChangeWatcher,
  workerIdentity,
  taskInfo,
  taskChangeDecision,
  type TaskChangeTeam,
} from "./task-change";
import { CoordinatorSession } from "./coordinator-session";
import { sessionSummary } from "./activity";
import { isCoordinator, rolePrompt } from "./terminals";
import { assignTask, openTaskOf, readLedger, writeStatus } from "./task-ledger";
import type { MemberStatus } from "./terminal-server";

// Beyin klasörü olmayan kök: rolePrompt depodaki istem tohumuna düşer (canlı kural metni girmez).
const SEED_ROOT = join(tmpdir(), "ws-isdeg-tohum-yok");

const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
// sonTeslim: çalışan önceki işi teslim etti (son iş zaman=1'den sonra)
const empty = {
  open: true,
  busy: false,
  context: 120_000,
  lastDelivery: new Date(1_000).toISOString(),
};

describe("isBilgisi / isDegisimiKarari", () => {
  it("İngilizce etiketler: [continue] devam, [take-over] proje sayılmaz, work open konusu (dil geçişi #142)", () => {
    const b = taskInfo("[workspace] [continue] add the parser test");
    expect(b.project).toBe("workspace");
    expect(b.continueLabel).toBe(true);
    expect(taskInfo("[continue] [robot-projesi] one more thing").project).toBe("robot-projesi");
    expect(taskInfo("[take-over] [robot-projesi] x").project).toBe("robot-projesi");
    expect(taskInfo("[x] request changes on card #12: darker").devam).toBe(true);
    // Sistem öneki: yeni `[Mensyn]` ve eski `[Workspace]` ikisi de [devam] etiketini tanır.
    expect(taskInfo("[Mensyn] [devam] renew").continueLabel).toBe(true);
    expect(taskInfo("[Workspace] [devam] renew").continueLabel).toBe(true);
    expect(taskInfo("[Mensyn] [continue] renew").continueLabel).toBe(true);
    expect(taskInfo("[Mensyn] [robot-projesi] x").project).toBe("robot-projesi");
    expect(taskInfo("[x] fix the login error").devam).toBe(false);
    // Metin içinde geçen etiket açık etiket sayılmaz.
    expect(taskInfo("[x] remember to write [continue]").continueLabel).toBe(false);
    expect(taskInfo("[sistem] New task. work open sistem talimat-ceviri").konu).toBe(
      "talimat-ceviri",
    );
  });

  it("etiket, calisma ac konusu ve devam işaretleri okunur", () => {
    expect(taskInfo("[sistem] Yeni iş. calisma ac sistem baglam-siniri, test yaz.")).toEqual({
      project: "sistem",
      depo: "sistem",
      konu: "baglam-siniri",
      devam: false,
      continueLabel: false,
    });
    expect(taskInfo("[sistem] DÜZELTME baglam-siniri işi: …").devam).toBe(true);
    expect(taskInfo("[x] [devam] şunu da ekle").devam).toBe(true);
    expect(taskInfo("[x] kart #12 için düzelt notu: renk koyu").devam).toBe(true);
    // "hatayı düzelt" yeni iş olabilir
    expect(taskInfo("[x] giriş hatasını düzelt").devam).toBe(false);
  });

  it("[devam] yalnız mesajın başındaki etiketlerden biriyse sayılır (2026-11-16)", () => {
    expect(taskInfo("[devam] sürüyor").devam).toBe(true);
    expect(taskInfo("  [Workspace] [DEVAM] Oturumun yenilendi").devam).toBe(true);
    expect(taskInfo("[robot-projesi] [#4] [devam] x").devam).toBe(true);
    // metnin içinde geçen [devam] yeni işi devam yapmaz
    expect(taskInfo("[workspace] Yeni iş: devam ederken başına [devam] yaz").devam).toBe(false);
    expect(taskInfo("[workspace] calisma ac sistem x\n[devam] yaz").devam).toBe(false);
    expect(taskInfo("[workspace] calisma ac sistem x · iş").project).toBe("workspace");
  });

  it("farklı proje / farklı iş / belirsiz → sıfırla; devam, aynı konu, meşgul, taze → ilet", () => {
    const last = { ...taskInfo("[roblox] calisma ac roblox envanter"), time: 1 };
    const k = (
      m: string,
      member: Pick<MemberStatus, "open" | "busy" | "context" | "lastDelivery"> = empty,
      s = last,
    ) => taskChangeDecision(s, taskInfo(m), member).kind;
    expect(k("[sistem] calisma ac sistem ofis")).toBe("sifirla");
    expect(k("[roblox] calisma ac roblox magaza")).toBe("sifirla");
    expect(k("[roblox] yeni bir şey yap")).toBe("sifirla");
    expect(k("[roblox] [devam] envantere sıralama ekle")).toBe("ilet");
    expect(k("[roblox] DÜZELTME: envanter ızgarası 4 sütun")).toBe("ilet");
    expect(k("[roblox] calisma ac roblox envanter, kalanı bitir")).toBe("ilet");
    // baştaki [devam] açık karardır: proje farklı olsa da oturum kalır (2026-11-16 Mochi)
    expect(k("[sistem] [devam] başka proje")).toBe("ilet");
    expect(k("[workspace] [devam] iletişim altyapısı")).toBe("ilet");
    expect(k("[devam] sürüyor", empty, null as never)).toBe("ilet");
    // metin kalıbıyla gelen devam (DÜZELTME) başka projede yine sıfırlar
    expect(k("[sistem] DÜZELTME: ofis ızgarası")).toBe("sifirla");
    expect(k("[sistem] calisma ac sistem ofis", { ...empty, busy: true })).toBe("ilet");
    expect(k("[sistem] iş", { ...empty, context: 25_000 }, null as never)).toBe("ilet");
    // önceki iş bilinmiyor + bağlam dolu: belirsiz → sıfırla
    expect(k("[sistem] iş", empty, null as never)).toBe("sifirla");
    // bağlam boyutuna bakılmaz: küçük bağlamda da farklı iş sıfırlanır
    expect(k("[sistem] calisma ac sistem ofis", { ...empty, context: 20_000 })).toBe("sifirla");
  });

  it("defterde açık iş varsa turu bitmiş çalışan sıfırlanmaz (2026-12-11 Luna #227 / Bolt #243)", () => {
    const last = { ...taskInfo("[roblox] calisma ac roblox envanter"), time: 1 };
    const k = (m: string, open: boolean) => taskChangeDecision(last, taskInfo(m), empty, open).kind;
    expect(k("[sistem] calisma ac sistem ofis", false)).toBe("sifirla");
    expect(k("[sistem] calisma ac sistem ofis", true)).toBe("ilet");
    expect(
      taskChangeDecision(last, taskInfo("[sistem] calisma ac sistem ofis"), empty, true),
    ).toEqual({
      kind: "ilet",
      neden: "open task in the ledger",
    });
    // önceki iş bilinmiyor + bağlam dolu da açık işte sıfırlamaz
    expect(taskChangeDecision(null, taskInfo("[sistem] iş"), empty, true).kind).toBe("ilet");
  });

  it("aynı proje etiketi, iş teslim edilmemişse → ilet; teslimden sonra [devam]'sız, farklı proje/konu → sıfırla", () => {
    // 02:39: proje koordinatörü yeniden açıldı; genel ve proje koordinatörü 3 sn arayla aynı işi
    // takip etti, ilki [devam] yazdı, ikincisi yazmadı → çalışan yanlışlıkla sıfırlandı.
    const t0 = 5_000_000;
    const last = {
      ...taskInfo("[video-projesi] [devam] videoyu kısalt"),
      topic: "video",
      repo: "video-projesi",
      time: t0,
    };
    const undelivered = { open: true, busy: false, context: 120_000 };
    const delivered = { ...undelivered, lastDelivery: new Date(t0 + 60_000).toISOString() };
    const k = (m: string, member: typeof undelivered & { lastDelivery?: string }, _now: number) =>
      taskChangeDecision(last, taskInfo(m), member).kind;
    // iş henüz teslim edilmedi: saatler sonra bile aynı projede ilet
    expect(k("[video-projesi] ses tonunu da düzelt", undelivered, t0 + 3_000)).toBe("ilet");
    expect(k("[video-projesi] ses tonunu da düzelt", undelivered, t0 + 5 * 3_600_000)).toBe("ilet");
    // teslim edip boşa düştü: [devam]'sız mesaj (kısa süre sonra bile) yeni iş → sıfırla; [devam] → ilet
    expect(k("[video-projesi] bir şey daha", delivered, t0 + 90_000)).toBe("sifirla");
    expect(k("[video-projesi] [devam] bir şey daha", delivered, t0 + 90_000)).toBe("ilet");
    // gerçekten farklı proje ya da aynı projede farklı konu: teslim beklenmez, sıfırla
    expect(k("[sistem] bir iş", undelivered, t0 + 3_000)).toBe("sifirla");
    expect(k("[video-projesi] calisma ac video-projesi kapak", undelivered, t0 + 3_000)).toBe(
      "sifirla",
    );
  });

  it("teslim: proje koordinatörüne mesaj ve calisma teslim sayılır (oyun-projesi şikâyeti)", () => {
    expect(isCoordinator("koordinator")).toBe(true);
    expect(isCoordinator("koordinator-oyun-projesi")).toBe(true);
    expect(isCoordinator("calisan2")).toBe(false);
    const a = (z: string, id: string, name: string, input: object) =>
      JSON.stringify({
        type: "assistant",
        timestamp: z,
        message: { content: [{ type: "tool_use", id, name, input }] },
      });
    const summary = sessionSummary([
      a("2026-10-19T02:00:00.000Z", "t1", "Bash", {
        command: "cd x && calisma teslim 2>&1 | tail -6",
      }),
      a("2026-10-19T02:01:00.000Z", "t2", "Bash", {
        command: "calisma tesliminden önce git status",
      }),
      a("2026-10-19T02:02:00.000Z", "t3", "SendMessage", {
        to: "koordinator-oyun-projesi",
        message: "bitti",
      }),
    ]);
    expect(summary.lastWorkSubmit).toBe("2026-10-19T02:00:00.000Z");
    expect(summary.messages.map((m) => m.recipient)).toEqual(["koordinator-oyun-projesi"]);
    // aynı projede, teslimden sonra [devam]'sız yeni iş → sıfırla
    const last = {
      ...taskInfo("[oyun-projesi] calisma ac oyun-projesi envanter"),
      time: Date.parse("2026-10-19T01:50:00.000Z"),
    };
    const member = {
      open: true,
      busy: false,
      context: 90_000,
      lastDelivery: summary.messages[0]!.time,
    };
    expect(
      taskChangeDecision(last, taskInfo("[oyun-projesi] mağazaya indirim ekle"), member).kind,
    ).toBe("sifirla");
    expect(
      taskChangeDecision(last, taskInfo("[oyun-projesi] [devam] ızgarayı daralt"), member).kind,
    ).toBe("ilet");
  });

  it("çalışan rol metni ve koordinatör metni: proje koordinatörü de aynı işi takip ederken [devam] yazar", () => {
    // Depodaki tohum sınanır (beyinsiz kök): canlı kural metni bu testi etkilemesin (dil geçişi #142).
    const t = rolePrompt(
      teamRoleList().find((r) => r.id === "koordinator")!,
      SEED_ROOT,
    );
    expect(t).toContain("when following up a task another coordinator handed out");
    expect(t).toContain("[continue]");
  });

  it("SendMessage adı → çalışan; koordinatör ve bilinmeyen ad dışarıda; eski uzman adı eşlenir", () => {
    expect(workerIdentity("calisan3")).toBe("calisan3");
    expect(workerIdentity("calisan3 [abc]")).toBe("calisan3");
    expect(workerIdentity("yazilim")).toBe("calisan1");
    expect(workerIdentity("koordinator")).toBeNull();
    expect(workerIdentity("koordinator-oyun-projesi")).toBeNull();
  });

  it("koordinatör rol metni (genel ve proje oturumları aynı metni alır) kuralı ve [devam] etiketini anlatır", () => {
    const t = rolePrompt(
      teamRoleList().find((r) => r.id === "koordinator")!,
      SEED_ROOT,
    );
    expect(t).toContain("line is added to the message and the system renews the session");
    expect(t).toContain("[continue]");
  });

  it("terminal sunucusu iş değişimi kaynağını tanır (Ali'nin yenilemesi sayılmaz)", () => {
    expect(parseClientMessage(JSON.stringify({ t: "yeni", kaynak: "is_degisimi" }))).toEqual({
      t: "yeni",
      kaynak: "is_degisimi",
    });
  });
});

/** Sahte ekip: devir mesajında üye bir süre meşgul olur, yeni oturumda yenileme zamanı ilerler. */
function fakeTeam(hour: { t: number }) {
  const memberEntries = new Map<string, MemberStatus>(
    ["calisan1", "calisan2"].map((id) => [
      id,
      { id, open: true, lastOutputAt: 0, busy: false, context: 150_000 },
    ]),
  );
  const events: string[] = [];
  let busyEnd = 0;
  const team: TaskChangeTeam & { events: string[]; members: typeof memberEntries } = {
    events: events,
    members: memberEntries,
    snapshot: () => {
      const u1 = memberEntries.get("calisan1")!;
      u1.busy = hour.t < busyEnd;
      return [...memberEntries.values()];
    },
    submit: (id, text) => {
      events.push(`submit ${id}: ${text.slice(0, 30)}`);
      busyEnd = hour.t + 4_000; // not yazıyor
      return true;
    },
    newSession: (id) => {
      events.push(`yeniOturum ${id}`);
      const u = memberEntries.get(id)!;
      u.yenileme = { time: hour.t + 1, kaynak: "is_degisimi" };
      u.context = 20_000;
      return true;
    },
  };
  return team;
}

describe("iş değişimi (uçtan uca: koordinatör kancası → bekçi → ekip)", () => {
  let dir: string;
  let db: Db;
  let close: () => void;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-isdeg-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Koordinatör oturumunu sahte SDK ile açar; SDK'ya verilen SendMessage kancasını döner. */
  function hook(watcher: TaskChangeWatcher, project?: { slug: string; ad: string; renk: null }) {
    let options: Options | undefined;
    const query = ((p: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
      options = p.options;
      void (async () => {
        for await (const m of p.prompt) void m;
      })();
      // Hiç bitmeyen, hiç mesaj üretmeyen akış.
      const gen = (async function* (): AsyncGenerator<never> {
        yield* [];
        await new Promise(() => {});
      })();
      return Object.assign(gen, { interrupt: async () => undefined, close: () => {} });
    }) as unknown as typeof sdkQuery;
    const o = new CoordinatorSession({
      role: teamRoleList().find((r) => r.id === "koordinator")!,
      db,
      log,
      repo: {
        workspaceRoot: dir,
        sessionOf: () => undefined,
        saveSession: () => {},
        writeRoleFiles: () => ({ prompt: join(dir, "p.md"), settings: join(dir, "a.json") }),
      },
      extraPath: () => null,
      query,
      taskChange: (to, m) => watcher.before(to, m),
      ...(project ? { project: project } : {}),
    });
    o.start();
    const m = options!.hooks!.PreToolUse![0] as HookCallbackMatcher;
    expect(m.matcher).toBe("SendMessage");
    expect(m.timeout).toBeGreaterThanOrEqual(120);
    return (to: string, message: string) =>
      m.hooks[0]!(
        {
          hook_event_name: "PreToolUse",
          tool_name: "SendMessage",
          tool_input: { to, message },
        } as unknown as PreToolUseHookInput,
        "t1",
        { signal: new AbortController().signal },
      );
  }

  it("proje koordinatörü: farklı işte devir + yeni oturum sonra mesaj; devamda dokunmaz", async () => {
    const hour = { t: 1_000_000 };
    const team = fakeTeam(hour);
    const watcher = new TaskChangeWatcher(team, {
      now: () => hour.t,
      bekle: async (ms) => {
        hour.t += ms;
      },
    });
    const send = hook(watcher, { slug: "oyun-projesi", ad: "Roblox", renk: null });

    // 1) İlk iş: önceki iş bilinmiyor, bağlam 150k → sıfırlanır, sonra mesaj gider.
    const r1 = await send("calisan1", "[oyun-projesi] calisma ac oyun-projesi envanter");
    expect(team.events).toEqual([
      expect.stringMatching(/^submit calisan1: \[Mensyn\] A new task is/),
      "yeniOturum calisan1",
    ]);
    expect(JSON.stringify(r1)).toContain("session was reset");

    // 2) Aynı işin düzeltmesi: sıfırlama yok, kanca boş döner.
    team.events.length = 0;
    hour.t += 60_000;
    const r2 = await send("calisan1", "[oyun-projesi] DÜZELTME: ızgara 4 sütun olsun");
    expect(team.events).toEqual([]);
    expect(r2).toEqual({});

    // 3) Meşgulken gelen mesaj işin ortası: dokunulmaz.
    team.members.get("calisan2")!.busy = true;
    expect(await send("calisan2", "[sistem] calisma ac sistem ofis")).toEqual({});
    expect(team.events).toEqual([]);

    // 4) Başka projeden yeni iş (bağlam küçük olsa da): yine sıfırlanır.
    hour.t += 60_000;
    expect(team.members.get("calisan1")!.context).toBe(20_000);
    await send("calisan1", "[sistem] calisma ac sistem ofis");
    expect(team.events.at(-1)).toBe("yeniOturum calisan1");

    // 5) Koordinatöre giden mesaj denetlenmez.
    team.events.length = 0;
    expect(await send("koordinator", "[sistem] bitti")).toEqual({});
    expect(team.events).toEqual([]);
  });

  it("açık görevli boştaki çalışan: yeni iş mesajı sıfırlamaz; teslimden sonra sıfırlar (gerçek defter)", async () => {
    const hour = { t: 1_000_000 };
    const team = fakeTeam(hour);
    const ledgerDir = join(dir, "ekip");
    mkdirSync(ledgerDir, { recursive: true });
    const watcher = new TaskChangeWatcher(team, {
      now: () => hour.t,
      bekle: async (ms) => {
        hour.t += ms;
      },
      ledger: {
        assignTask: (g) => assignTask(ledgerDir, g),
        handoverNote: () => {},
        openTask: (role) => openTaskOf(readLedger(ledgerDir), role),
      },
    });
    const send = (to: string, m: string) => watcher.before(to, m, "koordinator-workspace");
    // İlk iş: defter boş → önceki iş bilinmiyor, bağlam 150k → sıfırlanır.
    await send("calisan1", "[workspace] calisma ac system gunluk-test");
    expect(team.events.at(-1)).toBe("yeniOturum calisan1");
    expect(openTaskOf(readLedger(ledgerDir), "calisan1")?.topic).toBe("gunluk-test");
    // Çalışan ara durum yazdı, turu bitti (boşta), bağlamı doldu; iş defterde açık.
    writeStatus(ledgerDir, {
      role: "calisan1",
      status: "calisiyor",
      text: "1. adım",
      time: hour.t,
    });
    team.members.get("calisan1")!.context = 150_000;
    team.events.length = 0;
    hour.t += 60 * 60_000;
    // Başka konuda yeni iş: açık iş var → sıfırlama yok, mesaj mevcut oturuma gider.
    expect(await send("calisan1", "[workspace] calisma ac system baska-konu")).toBeNull();
    expect(team.events).toEqual([]);
    expect(watcher.kayitlar.at(-1)!.karar).toEqual({
      kind: "ilet",
      neden: "open task in the ledger",
    });
    // Teslimden sonra yeni iş: açık iş yok → sıfırlanır.
    writeStatus(ledgerDir, {
      role: "calisan1",
      status: "teslim",
      text: "Done: bitti",
      time: hour.t,
    });
    hour.t += 60_000;
    await send("calisan1", "[workspace] calisma ac system ucuncu-konu");
    expect(team.events.at(-1)).toBe("yeniOturum calisan1");
  });

  it("02:39 olayı: genel + proje koordinatörü 3 sn arayla aynı işi takip eder, ikincisi [devam]'sız → sıfırlama yok", async () => {
    const hour = { t: 1_000_000 };
    const team = fakeTeam(hour);
    const watcher = new TaskChangeWatcher(team, {
      now: () => hour.t,
      bekle: async (ms) => {
        hour.t += ms;
      },
    });
    const general = hook(watcher);
    const project = hook(watcher, { slug: "video-projesi", ad: "Video Projesi", renk: null });
    await project("calisan1", "[video-projesi] calisma ac video-projesi video, kısalt");
    team.events.length = 0;
    hour.t += 60_000;
    expect(await general("calisan1", "[video-projesi] [devam] ses tonunu da düzelt")).toEqual({});
    hour.t += 3_000;
    expect(
      await project("calisan1", "[video-projesi] ses tonunu da düzelt, yeniden render al"),
    ).toEqual({});
    expect(team.events).toEqual([]);
    expect(watcher.kayitlar.at(-1)!.karar.kind).toBe("ilet");
  });

  it("genel koordinatör de aynı kancayı alır; devir mesajı gönderilemezse mesaj yine gider", async () => {
    const hour = { t: 0 };
    const team = fakeTeam(hour);
    team.submit = () => false;
    const watcher = new TaskChangeWatcher(team, {
      now: () => hour.t,
      bekle: async (ms) => {
        hour.t += ms;
      },
    });
    const send = hook(watcher);
    const r = await send("calisan2", "[sistem] calisma ac sistem x");
    expect(JSON.stringify(r)).toContain("could not be reset");
  });
});
