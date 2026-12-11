// İş defteri: tek kayıt, numara, durum geçişleri, kilit, bozuk dosya; iş değişimi bekçisinin deftere
// yazması; çalışan kancasının [#no] ile işi veren koordinatöre yönlendirmesi.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LedgerError,
  CLOSED_MAX,
  OWNER_PROTECTION_MS,
  RESULT_LINE,
  otherCoordinatorOfTask,
  type AssignTaskInput,
  readLedger,
  ledgerPath,
  writeHandoverNote,
  writePlainResult,
  writeStatus,
  assignTask,
  cardApproved,
  approve,
} from "./task-ledger";
import { TaskChangeWatcher, type TaskChangeTeam } from "./task-change";
import {
  TASK_OWNER_HOOK,
  TASK_OWNER_HOOK_FILE,
  taskOwnerFile,
  saveTaskOwner,
  isHookCopyOld,
  redirectLog,
  readRedirects,
} from "./task-owner";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "is-defteri-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const ver = (o: Partial<AssignTaskInput> = {}) =>
  assignTask(dir, {
    role: "calisan1",
    coordinator: "koordinator",
    project: "workspace",
    topic: null,
    repo: null,
    followUp: false,
    time: 1000,
    ...o,
  });

describe("iş defteri: iş açma", () => {
  it("baştaki [devam] başka projedeki işi yarıda kapatmaz; o projenin işini tazeler (2026-11-16)", () => {
    // #1 workspace (genel); robot-projesi [robot-projesi] [devam] ile iş verdi (oturum kaldı) → #2, #1 açık;
    // sonra genel koordinatör [workspace] [devam] yazdı → #1 tazelenir
    ver({ topic: "iletisim", repo: "sistem" });
    expect(
      ver({
        coordinator: "koordinator-robot-projesi",
        project: "robot-projesi",
        followUp: true,
        continueLabel: true,
        time: 2000,
      }),
    ).toMatchObject({ isNew: true, closing: [], task: { no: 2 } });
    const r = ver({ followUp: true, continueLabel: true, time: 3000 });
    expect(r).toMatchObject({ isNew: false, closing: [], task: { no: 1, topic: "iletisim" } });
    const d = readLedger(dir);
    expect(d.lastNo).toBe(2);
    expect(d.tasks.map((i) => [i.no, i.status])).toEqual([
      [1, "verildi"],
      [2, "verildi"],
    ]);
    // numarasız durum yazımı en son dokunulan işe (tazelenen #1) gider
    expect(
      writeStatus(dir, { role: "calisan1", status: "calisiyor", text: "sürüyor", time: 3500 }).no,
    ).toBe(1);
    // bu projede iş yoksa yeni iş açılır, öbür projenin açık işi yine kapanmaz
    const y = ver({ project: "cad-projesi", followUp: true, continueLabel: true, time: 4000 });
    expect(y).toMatchObject({ isNew: true, closing: [], task: { no: 3, project: "cad-projesi" } });
    expect(readLedger(dir).tasks.filter((i) => i.status === "yarida")).toEqual([]);
    // işaretsiz yeni iş (oturum sıfırlanır) açık işlerin hepsini yarıda kapatır
    expect(ver({ topic: "baska", repo: "sistem", time: 5000 }).closing.sort()).toEqual([1, 2, 3]);
  });

  it("ilk iş #1, aynı role yeni konu #2 açar ve eskisini yarıda kapatır", () => {
    const a = ver({ topic: "a", repo: "sistem" });
    expect(a).toMatchObject({
      isNew: true,
      closing: [],
      task: { no: 1, status: "verildi", topic: "a" },
    });
    const b = ver({ topic: "b", repo: "sistem", time: 2000 });
    expect(b).toMatchObject({ isNew: true, closing: [1], task: { no: 2 } });
    const d = readLedger(dir);
    expect(d.lastNo).toBe(2);
    expect(d.tasks.find((i) => i.no === 1)).toMatchObject({
      status: "yarida",
      result: "new task arrived (#2)",
    });
  });

  it("aynı koordinatörün etiketsiz/konusuz mesajı, aynı konu ve [devam] aynı işi tazeler", () => {
    ver({ topic: "a", repo: "sistem" });
    expect(ver({ project: null, time: 2000 })).toMatchObject({
      isNew: false,
      task: { no: 1, topic: "a" },
    });
    expect(ver({ topic: "a", repo: "sistem" }).task.no).toBe(1);
    expect(ver({ project: "workspace", time: 3000 }).task.no).toBe(1);
    // başka koordinatörün açık [devam]'ı da aynı iş; süren işte sahip değişmez (Ö2, 2026-11-30)
    const d = ver({
      coordinator: "koordinator-robot-projesi",
      project: null,
      followUp: true,
      time: 4000,
    });
    expect(d).toMatchObject({ isNew: false, task: { no: 1, coordinator: "koordinator" } });
    expect(readLedger(dir).lastNo).toBe(1);
  });

  it("başka koordinatörün devam işaretsiz mesajı ve başka projenin [devam]'ı yeni iştir", () => {
    ver({ topic: "a" });
    expect(ver({ coordinator: "koordinator-cad-projesi", project: "cad-projesi" }).task.no).toBe(2);
    expect(
      ver({ coordinator: "koordinator-cad-projesi", project: "robot-projesi", followUp: true }).task.no,
    ).toBe(3);
  });

  it("teslimden sonra gelen [devam] işi açmaz; çalışan ara durum yazınca açılır; yarıda kalana devam yok", () => {
    ver({ topic: "a" });
    writeStatus(dir, { role: "calisan1", status: "teslim", text: "Bitti: x", time: 1500 });
    expect(ver({ followUp: true, time: 2000 }).task).toMatchObject({
      no: 1,
      status: "teslim",
      followUpAt: 2000,
    });
    // revize gerçekse çalışan yazar: iş o an açılır
    expect(
      writeStatus(dir, { role: "calisan1", status: "calisiyor", text: "revize", time: 2100 }),
    ).toMatchObject({ no: 1, status: "calisiyor", followUpAt: null });
    ver({ topic: "b" }); // #1 yarıda
    expect(ver({ topic: "c", time: 9 }).closing).toEqual([2]);
  });

  it("teslim/onaydan sonra işaretsiz konusuz mesaj yeni iş; aynı konu devam", () => {
    ver({ topic: "a", repo: "sistem" });
    writeStatus(dir, { role: "calisan1", status: "teslim", text: "Bitti: x", time: 1500 });
    expect(ver({ project: null, time: 2000 })).toMatchObject({
      isNew: true,
      closing: [],
      task: { no: 2 },
    });
    expect(readLedger(dir).tasks[0]!.status).toBe("teslim");
    writeStatus(dir, { role: "calisan1", status: "teslim", text: "Bitti: y", time: 2500 });
    approve(dir, 2, 2600);
    expect(ver({ topic: "a", repo: "sistem", time: 3000 }).task.no).toBe(3);
    writeStatus(dir, { role: "calisan1", status: "teslim", text: "Bitti: z", time: 3500 });
    expect(ver({ topic: "a", repo: "sistem", time: 4000 }).task).toMatchObject({
      no: 3,
      status: "teslim",
    });
  });

  it("roller birbirini etkilemez", () => {
    ver({ role: "calisan1", topic: "a" });
    ver({ role: "calisan2", topic: "a" });
    expect(readLedger(dir).tasks.map((i) => [i.no, i.role, i.status])).toEqual([
      [1, "calisan1", "verildi"],
      [2, "calisan2", "verildi"],
    ]);
  });
});

describe("iş defteri: çalışan durumu ve onay", () => {
  it("ara / soru / teslim / onay geçişleri", () => {
    ver({ topic: "a" });
    expect(
      writeStatus(dir, { role: "calisan1", status: "calisiyor", text: " taslak ", time: 2 }),
    ).toMatchObject({
      status: "calisiyor",
      interimStatus: "taslak",
    });
    expect(
      writeStatus(dir, { role: "calisan1", status: "bekliyor", text: "soru?", time: 3 }).status,
    ).toBe("bekliyor");
    const t = writeStatus(dir, {
      role: "calisan1",
      no: 1,
      status: "teslim",
      text: "Bitti: x",
      time: 4,
    });
    expect(t).toMatchObject({ status: "teslim", result: "Bitti: x", interimStatus: "soru?" });
    expect(approve(dir, 1, 5)).toMatchObject({ status: "onay", updatedAt: 5 });
    expect(() =>
      writeStatus(dir, { role: "calisan1", status: "calisiyor", text: "x", time: 6 }),
    ).toThrow(/was approved and closed/);
  });

  it("yanlış iş: yok, başka rolün, yarıda kapanmış, teslim edilmemiş onay", () => {
    expect(() =>
      writeStatus(dir, { role: "calisan1", status: "teslim", text: "x", time: 1 }),
    ).toThrow(/no recorded task/);
    ver({ topic: "a" });
    expect(() =>
      writeStatus(dir, { role: "calisan2", no: 1, status: "teslim", text: "x", time: 1 }),
    ).toThrow(/belongs to calisan1/);
    expect(() => approve(dir, 1, 1)).toThrow(/was not delivered/);
    expect(() => approve(dir, 9, 1)).toThrow(/#9/);
    ver({ topic: "b" });
    expect(() =>
      writeStatus(dir, { role: "calisan1", no: 1, status: "teslim", text: "x", time: 1 }),
    ).toThrow(/was closed midway/);
    // numarasız teslim son işe (#2)
    expect(writeStatus(dir, { role: "calisan1", status: "teslim", text: "x", time: 1 }).no).toBe(2);
  });

  it("devir notu sonucu kayda yazılır", () => {
    ver({ topic: "a" });
    writeHandoverNote(dir, 1, false);
    expect(readLedger(dir).tasks[0]!.handoverNote).toBe(false);
  });

  it("uzun metin kırpılır", () => {
    ver();
    const task = writeStatus(dir, {
      role: "calisan1",
      status: "teslim",
      text: "x".repeat(5000),
      time: 1,
    });
    expect(task.result!.length).toBeLessThan(4100);
  });
});

describe("iş defteri: dosya güvenliği", () => {
  it("bozuk dosya DefterHatasi verir ve üstüne yazılmaz", () => {
    writeFileSync(ledgerPath(dir), "{bozuk");
    expect(() => readLedger(dir)).toThrow(LedgerError);
    expect(() => ver()).toThrow(LedgerError);
    expect(readFileSync(ledgerPath(dir), "utf8")).toBe("{bozuk");
    expect(existsSync(`${ledgerPath(dir)}.kilit`)).toBe(false);
  });

  it("her yazımda önceki sağlam hâl .bak'a geçer", () => {
    ver();
    expect(existsSync(`${ledgerPath(dir)}.bak`)).toBe(false); // ilk yazımda önceki hâl yok
    const first = readFileSync(ledgerPath(dir), "utf8");
    ver({ role: "calisan2", time: 2000 });
    expect(readFileSync(`${ledgerPath(dir)}.bak`, "utf8")).toBe(first);
    expect(readLedger(dir).tasks).toHaveLength(2);
  });

  it("sıfır baytla dolmuş defter (elektrik kesintisi) yedekten okunur, bozuk dosya saklanır (2026-12-08)", () => {
    ver();
    ver({ role: "calisan2", time: 2000 });
    const path = ledgerPath(dir);
    writeFileSync(path, Buffer.alloc(4096)); // çökmede boyut kalır, içerik sıfır
    const d = readLedger(dir);
    expect(d.lastNo).toBe(1); // yalnız son değişiklik kaybolur
    expect(d.tasks.map((t) => t.role)).toEqual(["calisan1"]);
    // Sonraki yazım sağlam defteri geri yazar, numara çakışmaz; bozuk kopya incelemeye kalır.
    expect(ver({ role: "calisan3", time: 3000 }).task.no).toBe(2);
    expect(readLedger(dir).lastNo).toBe(2);
    const kept = readdirSync(dir).filter((f) => f.includes(".bozuk-"));
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(dir, kept[0]!)).every((b) => b === 0)).toBe(true);
  });

  it("ana dosya da yedek de bozuksa hata verir, hiçbirinin üstüne yazmaz", () => {
    writeFileSync(ledgerPath(dir), "{bozuk");
    writeFileSync(`${ledgerPath(dir)}.bak`, "{o da bozuk");
    expect(() => ver()).toThrow(LedgerError);
    expect(readFileSync(ledgerPath(dir), "utf8")).toBe("{bozuk");
    expect(readFileSync(`${ledgerPath(dir)}.bak`, "utf8")).toBe("{o da bozuk");
  });

  it("bayat kilit kırılır; taze kilit beklenir ve süre dolunca hata", () => {
    const lock = `${ledgerPath(dir)}.kilit`;
    writeFileSync(lock, "");
    const old = (Date.now() - 60_000) / 1000;
    utimesSync(lock, old, old);
    expect(ver().task.no).toBe(1);
    expect(existsSync(lock)).toBe(false);
    writeFileSync(lock, "");
    const t = Date.now();
    expect(() => ver()).toThrow(/lock could not be acquired/);
    expect(Date.now() - t).toBeGreaterThanOrEqual(4_900);
    rmSync(lock);
  }, 15_000);

  it("eşzamanlı süreçler numara çakıştırmaz", () => {
    // 4 ayrı node süreci aynı anda 10'ar iş açar (koordinatör + CLI aynı anda yazabilir).
    const script = join(dir, "yaz.mts");
    const module = new URL("./task-ledger.ts", import.meta.url).href;
    writeFileSync(
      script,
      `const { assignTask } = await import(${JSON.stringify(module)});\n` +
        `for (let i = 0; i < 10; i++) assignTask(process.argv[2], { role: "r" + process.argv[3] + "-" + i, coordinator: "k", project: null, topic: null, repo: null, followUp: false, time: Date.now() });\n`,
    );
    const tsx = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
    const processes = [0, 1, 2, 3].map((n) =>
      import("node:child_process").then(
        ({ spawn }) =>
          new Promise<number>((res) =>
            spawn(process.execPath, [tsx, script, dir, String(n)], { windowsHide: true }).on(
              "exit",
              (c) => res(c ?? -1),
            ),
          ),
      ),
    );
    return Promise.all(processes).then((codes) => {
      expect(codes).toEqual([0, 0, 0, 0]);
      const d = readLedger(dir);
      expect(d.lastNo).toBe(40);
      expect(new Set(d.tasks.map((i) => i.no)).size).toBe(40);
    });
  }, 60_000);

  it("kapanmış işler budanır, açıklar kalır", () => {
    for (let i = 0; i < CLOSED_MAX + 5; i++) ver({ topic: `k${i}`, time: i });
    const d = readLedger(dir);
    expect(d.tasks.filter((i) => i.status === "yarida").length).toBe(CLOSED_MAX);
    expect(d.tasks.filter((i) => i.status === "verildi").map((i) => i.no)).toEqual([
      CLOSED_MAX + 5,
    ]);
  });
});

describe("iş değişimi bekçisi: deftere yazma ve devir notu", () => {
  const team = (busy = false): TaskChangeTeam & { sent: string[] } => {
    const sent: string[] = [];
    return {
      sent: sent,
      snapshot: () =>
        [{ id: "calisan1", open: true, busy, baglam: 100_000, sonTeslim: null }] as never,
      submit: (_id, text) => {
        sent.push(text);
        return true;
      },
      newSession: () => true,
    };
  };
  const watcher = (e: TaskChangeTeam, isHandoverNoteExists?: () => boolean | null) => {
    const warnings: string[] = [];
    const b = new TaskChangeWatcher(e, {
      ayar: { handoverWaitMs: 0, openingWaitMs: 0, readyWaitMs: 0, pollMs: 0 },
      bekle: async () => {},
      log: { info: () => {}, warn: (_o, m) => warnings.push(m) },
      ledger: {
        assignTask: (g) => assignTask(dir, g),
        handoverNote: (no, y) => writeHandoverNote(dir, no, y),
        otherTask: (role, k) => otherCoordinatorOfTask(readLedger(dir), role, k, Date.now()),
      },
      ...(isHandoverNoteExists ? { isHandoverNoteExists: isHandoverNoteExists } : {}),
    });
    return { b, uyarilar: warnings };
  };

  it("koordinatör mesajı iş açar; aynı işin devamı numarayı korur", async () => {
    const { b } = watcher(team(true));
    await b.before(
      "calisan1",
      "[robot-projesi] calisma ac robot-projesi j1 · J1'i düzelt",
      "koordinator-robot-projesi",
    );
    await b.before("calisan1", "Bir de testleri çalıştır", "koordinator-robot-projesi");
    await b.before("calisan1", "[robot-projesi] [devam] düzelt notu", "koordinator");
    const d = readLedger(dir);
    expect(d.lastNo).toBe(1);
    expect(d.tasks[0]).toMatchObject({
      project: "robot-projesi",
      topic: "j1",
      repo: "robot-projesi",
      // Süren işe Genel'in [devam]'ı sahibi değiştirmez (Ö2, 2026-11-30): teslim işi verene döner.
      coordinator: "koordinator-robot-projesi",
    });
  });

  it("Ö2: başka koordinatörün süren işindeki çalışana [devam]'sız mesaj durdurulur; [devam] sahibi korur; [devral] devralır", async () => {
    const { b } = watcher(team(true));
    await b.before(
      "calisan1",
      "[robot-projesi] calisma ac robot-projesi j1 · J1",
      "koordinator-robot-projesi",
    );
    const reason = b.engel("calisan1", "[workspace] şu yeni işi yap", "koordinator");
    expect(reason).toContain("koordinator-robot-projesi");
    expect(reason).toContain("#1");
    expect(reason).toContain("[continue]");
    expect(reason).toContain("[take-over]");
    expect(b.engel("calisan1", "[robot-projesi] [devam] durumun ne?", "koordinator")).toBeNull();
    expect(b.engel("calisan1", "ek bilgi", "koordinator-robot-projesi")).toBeNull(); // işi veren
    expect(b.engel("calisan2", "boştaki çalışan", "koordinator")).toBeNull();

    expect(b.engel("calisan1", "[devral] [workspace] acil iş", "koordinator")).toBeNull();
    expect(b.engel("calisan1", "[take-over] [workspace] urgent", "koordinator")).toBeNull();
    expect(b.engel("calisan1", "[robot-projesi] [continue] status?", "koordinator")).toBeNull();
    await b.before("calisan1", "[devral] [workspace] acil iş", "koordinator");
    const d = readLedger(dir);
    expect(d.tasks.find((i) => i.no === 1)?.status).toBe("yarida");
    expect(d.tasks.find((i) => i.no === 2)).toMatchObject({
      coordinator: "koordinator",
      project: "workspace",
    });
  });

  it("Ö2: teslim edilmiş ya da 24 saatten eski açık iş engel olmaz", () => {
    ver({ coordinator: "koordinator-robot-projesi", project: "robot-projesi", time: 1000 });
    const d = readLedger(dir);
    expect(otherCoordinatorOfTask(d, "calisan1", "koordinator", 2000)?.no).toBe(1);
    expect(
      otherCoordinatorOfTask(d, "calisan1", "koordinator", 1000 + OWNER_PROTECTION_MS),
    ).toBeNull();
    expect(otherCoordinatorOfTask(d, "calisan1", "koordinator-robot-projesi", 2000)).toBeNull();
    d.tasks[0]!.status = "teslim";
    expect(otherCoordinatorOfTask(d, "calisan1", "koordinator", 2000)).toBeNull();
  });

  it("son işi robot-projesi olan boştaki çalışana [workspace] [devam]: oturum kalır, robot-projesi işi açık kalır (2026-11-16 Mochi)", async () => {
    const e = team();
    const { b } = watcher(e);
    await b.before("calisan1", "[workspace] calisma ac sistem iletisim · iş", "koordinator");
    await b.before(
      "calisan1",
      "[robot-projesi] calisma ac robot-projesi studio · iş",
      "koordinator-robot-projesi",
    );
    const before = e.sent.length;
    const info = await b.before("calisan1", "[workspace] [devam] şunu kontrol et", "koordinator");
    expect(info).toBeNull();
    expect(e.sent.length).toBe(before);
    const d = readLedger(dir);
    expect(d.tasks.find((i) => i.project === "robot-projesi")?.status).toBe("verildi");
    expect(d.tasks.at(-1)).toMatchObject({
      project: "workspace",
      coordinator: "koordinator",
      status: "verildi",
    });
  });

  it("devir notu yazılmadıysa koordinatöre söylenir, uyarı loglanır, yarıda kalan işe işlenir", async () => {
    const e = team();
    const { b, uyarilar: warnings } = watcher(e, () => false);
    await b.before("calisan1", "[workspace] calisma ac sistem a · iş A", "koordinator");
    await b.before("calisan1", "[workspace] calisma ac sistem b · iş B", "koordinator");
    const info = await b.before(
      "calisan1",
      "[cad-projesi] calisma ac cad-projesi c · iş C",
      "koordinator",
    );
    expect(info).toMatch(/No handoff note was written/);
    expect(warnings).toContain("handoff note was not written");
    expect(readLedger(dir).tasks.find((i) => i.no === 2)?.handoverNote).toBe(false);
  });

  it("devir notu yazıldıysa mesajda uyarı yok; denetim hatası mesajı durdurmaz", async () => {
    const { b } = watcher(team(), () => true);
    await b.before("calisan1", "[workspace] calisma ac sistem a · iş A", "koordinator");
    const info = await b.before(
      "calisan1",
      "[cad-projesi] calisma ac cad-projesi c · iş C",
      "koordinator",
    );
    expect(info).toMatch(/was reset/);
    expect(info).not.toMatch(/handoff note/i);
    expect(readLedger(dir).tasks.find((i) => i.no === 1)?.handoverNote).toBe(true);
    const { b: b2, uyarilar: warnings } = watcher(team(), () => {
      throw new Error("git yok");
    });
    await b2.before("calisan1", "[robot-projesi] calisma ac robot-projesi d · iş D", "koordinator");
    expect(
      await b2.before("calisan1", "[video-projesi] calisma ac x e · iş E", "koordinator"),
    ).toMatch(/was reset/);
    expect(warnings).toContain("could not check handoff note");
  });

  it("defter yazılamazsa mesaj yine gider, uyarı loglanır", async () => {
    writeFileSync(ledgerPath(dir), "{bozuk");
    const { b, uyarilar: warnings } = watcher(team(true));
    expect(await b.before("calisan1", "[workspace] iş", "koordinator")).toBeNull();
    expect(warnings).toContain("could not write to task ledger");
  });
});

/** Çalışan kancasını gerçek node süreciyle çalıştırır. */
function hook(role: string, tool_input: Record<string, unknown>, prefix?: string, raw?: string) {
  writeFileSync(join(dir, TASK_OWNER_HOOK_FILE), TASK_OWNER_HOOK);
  const r = spawnSync(
    process.execPath,
    [
      join(dir, TASK_OWNER_HOOK_FILE),
      taskOwnerFile(dir),
      redirectLog(dir),
      role,
      ...(prefix ? [prefix] : []),
    ],
    {
      input:
        raw ??
        JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "SendMessage", tool_input }),
      encoding: "utf8",
      windowsHide: true,
    },
  );
  expect(r.status).toBe(0);
  if (!r.stdout.trim()) return null;
  return (JSON.parse(r.stdout) as { hookSpecificOutput: { updatedInput: Record<string, unknown> } })
    .hookSpecificOutput.updatedInput;
}
const see = (name: string, time = Date.now()) =>
  saveTaskOwner(dir, "calisan9", { coordinator: name, project: null, topic: null, time: time });

// Gerçek durumlar (2026-11-30, `is durum`): biten işler defterde açık kalıyor, panel "sürüyor" sayıyordu.
describe("iş defteri: biten iş açık kalmaz (#107)", () => {
  it("#101: onaylanan işe sonradan gelen [devam] onu yeniden açmaz", () => {
    ver({ topic: "kalite-gozu" });
    writeStatus(dir, { role: "calisan1", status: "teslim", text: "Bitti: göz", time: 1500 });
    approve(dir, 1, 1600);
    expect(ver({ followUp: true, continueLabel: true, time: 2000 }).task).toMatchObject({
      no: 1,
      status: "onay",
    });
    // revize gerçekse çalışanın ara durumu işi açar (onaydan sonra devam geldiği için)
    expect(
      writeStatus(dir, { role: "calisan1", status: "calisiyor", text: "düzeltiyorum", time: 2100 }),
    ).toMatchObject({ status: "calisiyor" });
  });

  it("#103: teslimden sonra kısa mesaj gelse de `is onay` kapatır; eski defterde 'verildi'ye dönmüş teslim de", () => {
    ver({ topic: "rapor" });
    writeStatus(dir, { role: "calisan1", status: "teslim", text: "Bitti: rapor", time: 1500 });
    ver({ topic: "rapor", time: 1700 }); // aynı topic: devam
    expect(approve(dir, 1, 1800)).toMatchObject({ status: "onay" });
    // eski davranışın bıraktığı kayıt: sonuç var, durum verildi
    const d = readLedger(dir);
    d.tasks.push({ ...d.tasks[0]!, no: 2, status: "verildi", result: "Bitti: eski" });
    d.lastNo = 2;
    writeFileSync(ledgerPath(dir), JSON.stringify(d));
    expect(approve(dir, 2, 1900)).toMatchObject({ status: "onay" });
  });

  it("#105/#106: `is teslim` yerine düz mesajla gelen teslim bloğu işi 'teslim'e geçirir", () => {
    ver({ topic: "vla" });
    expect(
      writePlainResult(dir, { role: "calisan1", text: "VLA raporu hazır", time: 1100 }),
    ).toBeNull();
    expect(
      writePlainResult(dir, {
        role: "calisan1",
        no: 1,
        text: "[tubitak] Bitti: rapor v3",
        time: 1200,
      }),
    ).toMatchObject({
      no: 1,
      status: "teslim",
      result: "[tubitak] Bitti: rapor v3",
      deliveredAt: 1200,
    });
    // zaten teslimli/onaylı iş değişmez
    expect(
      writePlainResult(dir, { role: "calisan1", text: "Bitti: tekrar", time: 1300 }),
    ).toBeNull();
    expect(readLedger(dir).tasks[0]!.result).toBe("[tubitak] Bitti: rapor v3");
  });

  it("onay kartı onaylanınca kart açılmadan önce verilen iş kapanır, sonra verilen iş dokunulmaz", () => {
    ver({ topic: "tema" });
    writeStatus(dir, { role: "calisan1", status: "teslim", text: "Bitti: tema", time: 1500 });
    ver({ topic: "tema", time: 1600 }); // kart revizesi mesajı
    expect(cardApproved(dir, { role: "calisan1", cardOpened: 1550, time: 2000 })).toBe(1);
    expect(readLedger(dir).tasks[0]).toMatchObject({ status: "onay", updatedAt: 2000 });
    // kart açıldıktan sonra yeni iş: dokunulmaz; zaten onaylı iş için null
    ver({ topic: "yeni", time: 3000 });
    expect(cardApproved(dir, { role: "calisan1", cardOpened: 1550, time: 3100 })).toBeNull();
    expect(readLedger(dir).tasks[1]!.status).toBe("verildi");
    // sonuçsuz açık işte kart onayı sonucu da yazar
    expect(
      cardApproved(dir, {
        role: "calisan1",
        cardOpened: 3050,
        time: 3200,
        result: "Onay kartı #4",
      }),
    ).toBe(2);
    expect(readLedger(dir).tasks[1]).toMatchObject({ status: "onay", result: "Onay kartı #4" });
  });
});

describe("çalışan kancası: düz mesajla sonuç", () => {
  it("[#no] Bitti: … mesajı açık işi deftere 'teslim' yazar; ara durum mesajı yazmaz", () => {
    ver({ topic: "a", time: Date.now() - 5000 });
    hook("calisan1", { to: "koordinator", message: "[workspace] [#1] Ara: yarısı bitti" });
    expect(readLedger(dir).tasks[0]!.status).toBe("verildi");
    hook("calisan1", { to: "koordinator", message: "[workspace] [#1]\nBitti: x · Dosyalar: y" });
    expect(readLedger(dir).tasks[0]).toMatchObject({
      status: "teslim",
      result: "[workspace] [#1]\nBitti: x · Dosyalar: y",
    });
    expect(existsSync(`${ledgerPath(dir)}.kilit`)).toBe(false);
  });
});

describe("çalışan kancası: iş numarasıyla yönlendirme", () => {
  it("[#no] mesajı, adres ve etiket ne olursa olsun işi veren koordinatöre gider", () => {
    see("koordinator-robot-projesi");
    ver({ coordinator: "koordinator-robot-projesi", project: "robot-projesi" });
    expect(hook("calisan1", { to: "koordinator", message: "[workspace] [#1] Bitti: x" })).toEqual({
      to: "koordinator-robot-projesi",
      message: "[workspace] [#1] Bitti: x",
    });
    // etiketsizse işin projesi eklenir
    expect(hook("calisan1", { to: "koordinator-cad-projesi", message: "[#1] Bitti: y" })).toEqual({
      to: "koordinator-robot-projesi",
      message: "[robot-projesi] [#1] Bitti: y",
    });
    expect(readRedirects(dir).at(-1)).toMatchObject({ reason: "is-no", no: 1 });
  });

  it("doğru adres + etiket: dokunulmaz; genelin işi genelde kalır", () => {
    see("koordinator-robot-projesi");
    ver({ coordinator: "koordinator-robot-projesi", project: "robot-projesi" });
    expect(
      hook("calisan1", { to: "koordinator-robot-projesi", message: "[robot-projesi] [#1] Bitti" }),
    ).toBeNull();
    ver({ role: "calisan2", coordinator: "koordinator", project: "workspace" });
    expect(
      hook("calisan2", { to: "koordinator-robot-projesi", message: "[robot-projesi] [#2] Bitti" }),
    ).toEqual({
      to: "koordinator",
      message: "[robot-projesi] [#2] Bitti",
    });
  });

  it("işi veren proje oturumu görülmediyse ya da mesaj düştüyse genele", () => {
    ver({ coordinator: "koordinator-robot-projesi", project: "robot-projesi" });
    expect(
      hook("calisan1", { to: "koordinator-robot-projesi", message: "[robot-projesi] [#1] a" })?.to,
    ).toBe("koordinator");
    expect(readRedirects(dir).at(-1)).toMatchObject({ reason: "is-no-oturum-yok" });
    see("koordinator-robot-projesi");
    const m = { to: "koordinator", message: "[robot-projesi] [#1] b" };
    expect(hook("calisan1", m)?.to).toBe("koordinator-robot-projesi");
    expect(hook("calisan1", m)).toBeNull(); // yeniden deneme: genelde kalır
  });

  it("başka rolün ya da olmayan iş numarası iş sayılmaz: etiket kuralı geçerli, günlüğe yazılır", () => {
    see("koordinator-robot-projesi");
    ver({ role: "calisan2", coordinator: "koordinator-robot-projesi", project: "robot-projesi" });
    expect(hook("calisan1", { to: "koordinator", message: "[workspace] [#1] x" })).toBeNull();
    expect(hook("calisan1", { to: "koordinator", message: "[workspace] [#77] x" })).toBeNull();
    expect(readRedirects(dir).filter((k) => k.kind === "is-yok")).toHaveLength(2);
  });

  it("metnin içindeki [#no] sayılmaz (yalnız baştaki etiketler)", () => {
    see("koordinator-robot-projesi");
    ver({ coordinator: "koordinator-robot-projesi", project: "robot-projesi" });
    expect(
      hook("calisan1", { to: "koordinator", message: "[workspace] bkz. [#1] sonucu" }),
    ).toBeNull();
  });

  it("deneme öneki: önekli koordinatör adı kayıttan aynen alınır", () => {
    see("deneme-koordinator-robot-projesi");
    ver({ coordinator: "deneme-koordinator-robot-projesi", project: "robot-projesi" });
    expect(hook("calisan1", { to: "deneme-koordinator", message: "[#1] x" }, "deneme-")?.to).toBe(
      "deneme-koordinator-robot-projesi",
    );
  });
});

describe("çalışan kancası: hatalar sessiz yutulmaz", () => {
  it("bozuk girdi ve bozuk defter günlüğe yazılır, mesaj durmaz", () => {
    expect(hook("calisan1", {}, undefined, "{bozuk")).toBeNull();
    expect(readRedirects(dir).at(-1)).toMatchObject({ kind: "hata", place: "kanca" });
    writeFileSync(ledgerPath(dir), "{bozuk");
    expect(hook("calisan1", { to: "koordinator", message: "[workspace] [#1] x" })).toBeNull();
    expect(
      readRedirects(dir).some(
        (k) => k.kind === "hata" && (k as { place?: string }).place === "okuma",
      ),
    ).toBe(true);
  });
});

describe("diskteki kanca kopyası", () => {
  it("yoksa ya da aynıysa null, farklıysa yolu", () => {
    expect(isHookCopyOld(dir)).toBeNull();
    writeFileSync(join(dir, TASK_OWNER_HOOK_FILE), TASK_OWNER_HOOK);
    expect(isHookCopyOld(dir)).toBeNull();
    writeFileSync(join(dir, TASK_OWNER_HOOK_FILE), "// eski");
    expect(isHookCopyOld(dir)).toBe(join(dir, TASK_OWNER_HOOK_FILE));
  });
});

describe("iş adımları", () => {
  it("mesajdaki adımlar işe yazılır; ara sonuç ilerletir, teslim bitirir", () => {
    const { task: task } = ver({ steps: ["incele", "yaz", "test et"], title: "İş listesi" });
    expect(task.steps?.map((a) => a.status)).toEqual(["suruyor", "bekliyor", "bekliyor"]);
    expect(task.title).toBe("İş listesi");
    let k = writeStatus(dir, {
      role: "calisan1",
      status: "calisiyor",
      text: "inceleme bitti",
      time: 2,
    });
    expect(k.steps?.map((a) => a.status)).toEqual(["bitti", "suruyor", "bekliyor"]);
    // Soru adımı ilerletmez.
    k = writeStatus(dir, { role: "calisan1", status: "bekliyor", text: "hangi renk?", time: 3 });
    expect(k.steps?.map((a) => a.status)).toEqual(["bitti", "suruyor", "bekliyor"]);
    k = writeStatus(dir, { role: "calisan1", status: "teslim", text: "Bitti: x", time: 4 });
    expect(k.steps?.every((a) => a.status === "bitti")).toBe(true);
    expect(readLedger(dir).tasks[0]!.steps).toHaveLength(3);
  });

  it("numaralı ara sonuç o adıma kadar bitirir", () => {
    ver({ steps: ["a", "b", "c", "d"] });
    const k = writeStatus(dir, {
      role: "calisan1",
      status: "calisiyor",
      text: "üçü de bitti",
      time: 2,
      step: 3,
    });
    expect(k.steps?.map((a) => a.status)).toEqual(["bitti", "bitti", "bitti", "suruyor"]);
  });

  it("devam mesajındaki ek adımlar sona eklenir; adımsız işte alan yok", () => {
    ver({ topic: "k", steps: ["a"] });
    const r = ver({ topic: "k", followUp: true, steps: ["a", "b"] });
    expect(r.isNew).toBe(false);
    expect(r.task.steps?.map((a) => a.text)).toEqual(["a", "b"]);
    const stepless = ver({ role: "calisan2" }).task;
    expect(stepless.steps).toBeUndefined();
    expect(
      writeStatus(dir, { role: "calisan2", status: "calisiyor", text: "x", time: 9 }).steps,
    ).toBeUndefined();
  });

  it("bekçi koordinatör mesajındaki Adımlar listesini ve başlığı deftere geçirir", async () => {
    const b = new TaskChangeWatcher(
      {
        snapshot: () =>
          [{ id: "calisan1", open: true, busy: true, baglam: 1000, sonTeslim: null }] as never,
        submit: () => true,
        newSession: () => true,
      },
      {
        ayar: { handoverWaitMs: 0, openingWaitMs: 0, readyWaitMs: 0, pollMs: 0 },
        bekle: async () => {},
        ledger: { assignTask: (g) => assignTask(dir, g), handoverNote: () => {} },
      },
    );
    await b.before(
      "calisan1",
      "[workspace] Sohbete iş listesi ekle.\ncalisma ac sistem is-listesi\nAdımlar:\n1) İncele\n2) Yaz",
      "koordinator",
    );
    const task = readLedger(dir).tasks.at(-1)!;
    expect(task.steps?.map((a) => a.text)).toEqual(["İncele", "Yaz"]);
    expect(task.title).toBe("Sohbete iş listesi ekle");
  });
});

describe("SONUC_SATIRI iki dil (dil geçişi #142)", () => {
  it("Done: ve Bitti: teslim bloğunun ilk satırı; metin içindeki geçiş sayılmaz", () => {
    expect(RESULT_LINE.test("[workspace] [#142] Done: translated")).toBe(true);
    expect(RESULT_LINE.test("[workspace] Bitti: çevrildi")).toBe(true);
    expect(RESULT_LINE.test("[workspace] the task is Done: soon")).toBe(false);
  });
});
