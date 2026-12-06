// Odak uçtan uca: sinyaller (sohbet + iş defteri + commit) → koordinatörün özeti → web'in okuduğu odak.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agendaFocus,
  agendaFocusSentence,
  agendaFocusFix,
  focusSignalSummary,
  openDatabase,
  projects,
  chatItems,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { ledgerPath } from "./team/task-ledger";
import { FocusTracking, taskLedgerSignals } from "./agenda-focus";
import type { Logger } from "./logger";

const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
const NOW = new Date("2026-11-24T12:00:00Z");
const PROFILE = `- Öncelik (2026-10-19): 1) Sample Robotics / robot kol, 2) Workspace.
- Bırakılanlar (yeniden önerme): eski-site. Rafta: yeni-proje.
`;

describe("OdakTakibi", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let stateDir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "gundem-odak-"));
    stateDir = join(dir, "ekip");
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(join(dir, "profil.md"), PROFILE);
    const o = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = o.db;
    close = () => o.sqlite.close();
    const project = (slug: string, name: string, category = "aktif") =>
      db
        .insert(projects)
        .values({ slug, name, repoPath: join(dir, slug), category } as never)
        .run();
    project("robot-projesi", "Sample Robotics");
    project("workspace", "Workspace");
    project("yeni-proje", "yeni-proje");
    project("eski", "Eski", "kapali");
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const is = (no: number, project: string | null, topic: string, hoursAgo: number) => ({
    no,
    rol: "calisan1",
    koordinator: "koordinator",
    proje: project,
    konu: topic,
    depo: null,
    durum: "calisiyor",
    verildi: NOW.getTime() - hoursAgo * 3600_000,
    guncellendi: NOW.getTime() - hoursAgo * 3600_000,
    sonuc: null,
    araDurum: null,
    devirNotu: null,
  });
  const writeLedger = (tasks: object[]) =>
    writeFileSync(ledgerPath(stateDir), JSON.stringify({ surum: 1, sonNo: 99, isler: tasks }));
  const message = (id: string, project: string, hoursAgo: number) =>
    db
      .insert(chatItems)
      .values({
        itemId: id,
        kind: "kullanici",
        data: "{}",
        project: project,
        at: new Date(NOW.getTime() - hoursAgo * 3600_000).toISOString(),
      })
      .run();
  const tracking = (commits: { proje: string; hoursAgo: number }[] = []) =>
    new FocusTracking({
      db,
      profil: join(dir, "profil.md"),
      stateDir,
      log,
      commits: async () =>
        commits.map((c) => ({
          project: c.proje,
          kind: "commit" as const,
          time: new Date(NOW.getTime() - c.hoursAgo * 3600_000).toISOString(),
        })),
    });

  it("iş defterinde proje slug ya da ad olarak geçebilir; eski ve projesiz iş sayılmaz", () => {
    writeLedger([
      is(1, "workspace", "bilgi-merkezi", 1),
      is(2, "Sample Robotics", "site", 2),
      is(3, null, "genel", 1),
      is(4, "workspace", "eski-is", 200),
    ]);
    const projectList = [
      { slug: "workspace", ad: "Workspace", repoPath: "", sira: 1 },
      { slug: "robot-projesi", ad: "Sample Robotics", repoPath: "", sira: 0 },
    ];
    expect(taskLedgerSignals(stateDir, projectList, NOW).map((s) => [s.project, s.title])).toEqual([
      ["workspace", "bilgi merkezi"],
      ["robot-projesi", "site"],
    ]);
  });

  it("sinyallerden odağı çıkarır; raftaki ve kapalı proje aday olmaz; düzeltme anında geçerli", async () => {
    writeLedger([is(1, "workspace", "bilgi-merkezi", 1), is(2, "yeni-proje", "vitrin", 1)]);
    message("a", "workspace", 1);
    message("b", "workspace", 2);
    message("c", "robot-projesi", 30);
    const t = tracking([{ proje: "robot-projesi", hoursAgo: 3 }]);
    expect(await t.tick(NOW)).toBe(true);

    const summary = focusSignalSummary(db)!;
    expect(summary.projects.map((p) => p.project)).toEqual(["robot-projesi", "workspace"]);
    expect(summary.candidates.map((a) => a.project)).toEqual(["workspace", "robot-projesi"]);
    expect(agendaFocus(db, NOW)).toMatchObject({ project: "workspace", topic: "bilgi merkezi" });
    expect(agendaFocusSentence(db, NOW)).toBe(
      "Şu an Workspace üzerinde çalışıyorsunuz: bilgi merkezi.",
    );

    // Ali tek tıkla düzeltir: koordinatörün sonraki turu düzeltmeyi ezmez.
    expect(agendaFocusFix(db, "robot-projesi", NOW)?.project).toBe("robot-projesi");
    await t.tick(new Date(NOW.getTime() + 60_000));
    expect(agendaFocus(db, new Date(NOW.getTime() + 60_000)).project).toBe("robot-projesi");
  });

  it("hızlı değişim: yeni mesajlar bir sonraki turda odağı değiştirir; değişmeyen özet yeniden yazılmaz", async () => {
    message("a", "workspace", 20);
    const t = tracking();
    expect(await t.tick(NOW)).toBe(true);
    expect(await t.tick(NOW)).toBe(false);
    expect(agendaFocus(db, NOW).project).toBe("workspace");
    message("b", "robot-projesi", 0.1);
    message("c", "robot-projesi", 0.2);
    expect(await t.tick(NOW)).toBe(true);
    expect(agendaFocus(db, NOW).project).toBe("robot-projesi");
  });

  it("bozuk iş defteri odağı durdurmaz", async () => {
    writeFileSync(ledgerPath(stateDir), "{bozuk");
    message("a", "workspace", 1);
    await tracking().tick(NOW);
    expect(agendaFocus(db, NOW).project).toBe("workspace");
  });
});
