// Onay kutusu uçtan uca (sahte depo): `onay ac` CLI (gerçek süreç) → DB → sayfanın okuduğu liste →
// Direktör kararı (API'nin kullandığı fonksiyon) → koordinatör işleyicisi → `calisma teslim` (gerçek
// süreç) ile main'e birleştirme. Düzelt notu uzmana, ret nedeni profile gider.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  pendingApprovalSummary,
  pendingApprovalCount,
  chatMessages,
  correctionList,
  approvalOpen,
  approvalFind,
  approvalDecisionVer,
  approvalList,
  openDatabase,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { open } from "./work";
import { repoRoot } from "./env";
import { approvalTick, addProfileReject } from "./approval-handler";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { windowsHide: true, cwd, encoding: "utf8" }).trim();

let root: string;
let mainDir: string;
let dbPath: string;
let db: Db;
let close: () => void;
let outgoing: { rol: string; metin: string }[];

function cliEnv(role: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    WORKSPACE_ROOT: root,
    DB_PATH: dbPath,
    WORKTREE_DIR: join(root, "veri", "worktrees"),
    LOG_DIR: join(root, "veri", "logs"),
    WORKSPACE_ROLE: role,
  };
}

/** Gerçek `onay` CLI'ı (bin/onay ile aynı giriş). */
function approvalCli(cwd: string, role: string, ...args: string[]): string {
  return execFileSync(
    process.execPath,
    [
      resolve(repoRoot, "node_modules", "tsx", "dist", "cli.mjs"),
      resolve(repoRoot, "apps", "coordinator", "src", "cli", "approval.ts"),
      ...args,
    ],
    { windowsHide: true, cwd, env: cliEnv(role), encoding: "utf8" },
  ).trim();
}

const bag = () => ({
  kok: root,
  profil: join(root, "veri", "ali-profili.md"),
  gonder: (role: string, text: string) => {
    outgoing.push({ rol: role, metin: text });
    return true;
  },
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "onay-"));
  mainDir = join(root, "projeler", "deneme");
  mkdirSync(mainDir, { recursive: true });
  mkdirSync(join(root, "veri"), { recursive: true });
  git(mainDir, "init", "-q", "-b", "main");
  git(mainDir, "config", "user.name", "Test");
  git(mainDir, "config", "user.email", "test@example.com");
  git(mainDir, "config", "core.autocrlf", "false");
  writeFileSync(join(mainDir, ".calisma.json"), JSON.stringify({ kontroller: [] }));
  writeFileSync(join(mainDir, "a.txt"), "bir\n");
  git(mainDir, "add", ".");
  git(mainDir, "commit", "-q", "-m", "Initial");
  writeFileSync(join(root, "veri", "ali-profili.md"), "# Ali profili\n\n## Genel\n- Kısa.\n");
  dbPath = join(root, "veri", "workspace.db");
  const o = openDatabase({ path: dbPath, migrationsFolder: defaultMigrationsFolder() });
  db = o.db;
  close = () => o.sqlite.close();
  outgoing = [];
});

afterEach(() => {
  close();
  rmSync(root, { recursive: true, force: true });
});

describe("onay kutusu uçtan uca", () => {
  it("kontroller kart açılırken koşar; main ve dal değişmediyse onayda yeniden koşmadan birleşir", async () => {
    const counter = join(root, "kontrol-sayaci.txt").replace(/\\/g, "/");
    writeFileSync(
      join(mainDir, ".calisma.json"),
      JSON.stringify({
        kontroller: [`node -e "require('fs').appendFileSync('${counter}', 'x')"`],
      }),
    );
    git(mainDir, "commit", "-qam", "Add check");
    const wt = open({ kok: root, rol: "calisan1" }, "deneme", "hizli", { kurulum: false });
    writeFileSync(join(wt.yol, "b.txt"), "yeni\n");
    git(wt.yol, "add", "b.txt");
    git(wt.yol, "commit", "-q", "-m", "Add b");
    const main = git(mainDir, "rev-parse", "main");

    const output = approvalCli(wt.yol, "calisan1", "ac", "--baslik", "Hızlı", "--ozet", "Deneme");
    expect(output).toMatch(/Opened: approval #1/);
    expect(readFileSync(counter, "utf8")).toBe("x");
    const card = approvalList(db)[0]!;
    const head = git(wt.yol, "rev-parse", "HEAD");
    expect(card.commit).toBe(head);
    expect(card.technical).toContain(
      `Pre-check: calisan1/hizli ${head.slice(0, 7)} on top of main ${main.slice(0, 7)}`,
    );

    approvalDecisionVer(db, card.id, "onayla");
    await approvalTick(db, bag());
    const son = approvalFind(db, card.id)!;
    expect(son.status).toBe("onaylandi");
    expect(readFileSync(counter, "utf8")).toBe("x"); // onayda kontrol yeniden koşmadı
    expect(son.result).toContain("Checks: had already passed, not re-run");
    expect(git(mainDir, "rev-parse", "main")).toBe(head);
  });

  it("CLI → DB → liste → Onayla → calisma teslim → main", async () => {
    const wt = open({ kok: root, rol: "calisan1" }, "deneme", "yeni-ozellik", { kurulum: false });
    writeFileSync(join(wt.yol, "b.txt"), "yeni\n");
    git(wt.yol, "add", "b.txt");
    git(wt.yol, "commit", "-q", "-m", "Add b");

    const output = approvalCli(
      wt.yol,
      "calisan1",
      "ac",
      "--baslik",
      "Yeni özellik",
      "--ozet",
      "B dosyası eklendi",
      "--onizleme",
      "C:\\Workspace\\veri\\gecici\\deneme\\ekran.png",
      "--gerekce",
      "Profile uygun en sade yol",
      "--alternatif",
      "A yolu",
      "--alternatif",
      "C yolu",
      "--risk",
      "1",
    );
    expect(output).toContain("Opened: approval #1");

    // Sayfanın okuduğu liste ve rozet sayısı
    const [card] = approvalList(db);
    expect(card).toMatchObject({
      no: 1,
      title: "Yeni özellik",
      project: "deneme",
      role: "calisan1",
      branch: "calisan1/yeni-ozellik",
      risk: 1,
      action: "birlestir",
      status: "bekliyor",
    });
    expect(resolve(card!.worktree!)).toBe(resolve(wt.yol));
    expect(JSON.parse(card!.alternatives)).toEqual(["A yolu", "C yolu"]);
    expect(pendingApprovalCount(db)).toBe(1);
    expect(pendingApprovalSummary(approvalList(db))).toContain(
      "1 bekleyen onay. Bir: Yeni özellik (deneme)",
    );

    // Direktör: Onayla (API rotasının çağırdığı fonksiyon) → koordinatör işler
    expect(approvalDecisionVer(db, card!.id, "onayla")?.status).toBe("isleniyor");
    expect(pendingApprovalCount(db)).toBe(0);
    expect(await approvalTick(db, bag())).toBe(1);

    const son = approvalFind(db, 1)!;
    expect(son.status).toBe("onaylandi");
    expect(son.result).toContain("Merged into main");
    expect(git(mainDir, "log", "--oneline", "-1")).toContain("Add b");
    expect(readFileSync(join(mainDir, "b.txt"), "utf8")).toBe("yeni\n");
    expect(outgoing).toEqual([{ rol: "calisan1", metin: expect.stringContaining("birleşti") }]);
    expect(await approvalTick(db, bag())).toBe(0); // tekrar işlenmez
  }, 120_000);

  it("birleştirme çakışırsa kart Ali'ye dönmez: koordinatörde, koordinatöre ayrıntı, uzmana bilgi; onay birlestir tamamlar", async () => {
    const wt = open({ kok: root, rol: "calisan1" }, "deneme", "cakisma", { kurulum: false });
    writeFileSync(join(wt.yol, "a.txt"), "dal\n");
    git(wt.yol, "commit", "-qam", "Dal değişikliği");
    // açılışta çakışma kartı açtırmaz (ön kontrol dalı main'e kurar)
    expect(() => {
      writeFileSync(join(mainDir, "a.txt"), "önce\n");
      git(mainDir, "commit", "-qam", "Erken main değişikliği");
      try {
        approvalCli(wt.yol, "calisan1", "ac", "--baslik", "Erken", "--ozet", "Deneme");
      } finally {
        git(mainDir, "reset", "-q", "--hard", "HEAD~1");
      }
    }).toThrow();
    expect(approvalList(db)).toHaveLength(0);
    approvalCli(wt.yol, "calisan1", "ac", "--baslik", "Çakışan", "--ozet", "Deneme");
    // kart açıldıktan sonra main çakışan yönde ilerler
    writeFileSync(join(mainDir, "a.txt"), "main\n");
    git(mainDir, "commit", "-qam", "Main değişikliği");
    const card = approvalList(db)[0]!;
    approvalDecisionVer(db, card.id, "onayla");
    await approvalTick(db, bag());

    const son = approvalFind(db, card.id)!;
    expect(son.status).toBe("koordinatorde");
    expect(son.decision).toBe("onayla"); // Ali'nin onayı korunur
    expect(son.result).toMatch(/^conflict with main/);
    expect(pendingApprovalCount(db)).toBe(0); // Ali'nin önüne gelmez
    expect(approvalList(db).map((k) => k.no)).toContain(card.no); // sayfada görünür
    const coord = outgoing.find((g) => g.rol === "koordinator")!;
    expect(coord.metin).toContain(`[Onay #${card.no} · koordinatörde]`);
    expect(coord.metin).toContain(wt.yol);
    expect(coord.metin).toContain("calisan1/cakisma");
    expect(coord.metin).toContain(`approval merge ${card.no}`);
    expect(outgoing.find((g) => g.rol === "calisan1")?.metin).toContain(
      "The coordinator is fixing it",
    );
    expect(await approvalTick(db, bag())).toBe(0); // tekrar işlenmez

    // Ali'den onay alınmadan karar verilemez; koordinatör düzeltip birleştirir
    expect(approvalDecisionVer(db, card.id, "onayla")).toBeNull();
    git(wt.yol, "rebase", "main", "-X", "theirs");
    writeFileSync(join(wt.yol, "a.txt"), "birleşik\n");
    git(wt.yol, "commit", "-qam", "Resolve conflict with main");
    const output = approvalCli(wt.yol, "koordinator", "birlestir", String(card.no));
    expect(output).toContain(`#${card.no} merged`);

    const k = approvalFind(db, card.id)!;
    expect(k.status).toBe("onaylandi");
    // çakışma çözümü + yaması değişen (yeniden kurulan) dal commit'i: ikisi de düzeltme olarak görünür
    expect(correctionList(k)).toContainEqual(expect.stringContaining("Resolve conflict with main"));
    expect(readFileSync(join(mainDir, "a.txt"), "utf8")).toBe("birleşik\n");
    const notification = db.select().from(chatMessages).all().at(-1)!;
    expect(notification).toMatchObject({ role: "bildirim" });
    expect(notification.content).toContain(`Approval #${card.no}`);
    expect(notification.content).toContain(`${correctionList(k).length} fix commit(s)`);
  }, 180_000);

  it("onaydan sonra dala eklenen commit birleşmez: koordinatöre gider, onay birlestir ile kartta listelenerek birleşir (#26 olayı)", async () => {
    const wt = open({ kok: root, rol: "calisan3" }, "deneme", "stil", { kurulum: false });
    writeFileSync(join(wt.yol, "b.txt"), "onaylı\n");
    git(wt.yol, "add", "b.txt");
    git(wt.yol, "commit", "-q", "-m", "Approved change");
    approvalCli(wt.yol, "calisan3", "ac", "--baslik", "Önizleme", "--ozet", "Onaylanacak hâli");
    const card = approvalList(db)[0]!;
    expect(card.commit).toBe(git(wt.yol, "rev-parse", "HEAD")); // tam SHA karta yazılır

    // Direktör onaylar; işlenmeden önce uzman aynı dala commit ekler
    approvalDecisionVer(db, card.id, "onayla");
    writeFileSync(join(wt.yol, "c.txt"), "onaysız\n");
    git(wt.yol, "add", "c.txt");
    git(wt.yol, "commit", "-q", "-m", "Unapproved style v2");
    await approvalTick(db, bag());

    const k = approvalFind(db, card.id)!;
    expect(k.status).toBe("koordinatorde");
    expect(k.result).toMatch(/^1 commit\(s\) were added to the branch after approval/);
    expect(k.result).toContain("Unapproved style v2");
    expect(git(mainDir, "log", "--format=%s")).toBe("Initial"); // hiçbir şey birleşmedi
    expect(outgoing.find((g) => g.rol === "koordinator")?.metin).toContain("Unapproved style v2");
    expect(pendingApprovalCount(db)).toBe(0);

    // yalnız koordinatördeki kart birleştirilebilir (bekleyen kart için yasak)
    expect(() => approvalCli(wt.yol, "koordinator", "birlestir", "99")).toThrow();
    approvalCli(wt.yol, "koordinator", "birlestir", String(card.no));
    const son = approvalFind(db, card.id)!;
    expect(son.status).toBe("onaylandi");
    expect(correctionList(son)).toEqual([expect.stringContaining("Unapproved style v2")]);
    expect(git(mainDir, "log", "--format=%s")).toBe(
      "Unapproved style v2\nApproved change\nInitial",
    );
  }, 180_000);

  it("uzman başka dala geçtiyse Onayla kartın kendi dalını birleştirir, açık dala dokunmaz (#42 olayı)", async () => {
    const wt = open({ kok: root, rol: "calisan2" }, "deneme", "tasarim-a", { kurulum: false });
    writeFileSync(join(wt.yol, "b.txt"), "tasarım A\n");
    git(wt.yol, "add", "b.txt");
    git(wt.yol, "commit", "-q", "-m", "Approved design A");
    approvalCli(wt.yol, "calisan2", "ac", "--baslik", "Tasarım A", "--ozet", "Kartlar");
    const card = approvalList(db)[0]!;
    expect(card.branch).toBe("calisan2/tasarim-a");

    // Onay beklerken uzman aynı worktree'de yeni işe geçer ve commit atar
    const fresh = open({ kok: root, rol: "calisan2" }, "deneme", "baska-is", { kurulum: false });
    expect(resolve(fresh.yol)).toBe(resolve(wt.yol));
    writeFileSync(join(wt.yol, "c.txt"), "başka\n");
    git(wt.yol, "add", "c.txt");
    git(wt.yol, "commit", "-q", "-m", "Unrelated work");

    approvalDecisionVer(db, card.id, "onayla");
    await approvalTick(db, bag());

    const son = approvalFind(db, card.id)!;
    expect(son.status).toBe("onaylandi");
    expect(git(mainDir, "log", "--format=%s")).toBe("Approved design A\nInitial");
    expect(git(wt.yol, "rev-parse", "--abbrev-ref", "HEAD")).toBe("calisan2/baska-is");
    expect(git(wt.yol, "log", "--format=%s", "-1")).toBe("Unrelated work"); // uzmanın dalı aynen durur
    expect(git(mainDir, "worktree", "list")).not.toContain("_teslim"); // geçici worktree kaldırıldı
  }, 180_000);

  it("teslim başarılı dese de onaylı commit main'de yoksa kart birleşti olmaz, koordinatöre düşer", async () => {
    const wt = open({ kok: root, rol: "calisan1" }, "deneme", "sahte", { kurulum: false });
    writeFileSync(join(wt.yol, "b.txt"), "x\n");
    git(wt.yol, "add", "b.txt");
    git(wt.yol, "commit", "-q", "-m", "Never merged");
    approvalCli(wt.yol, "calisan1", "ac", "--baslik", "Sahte", "--ozet", "x");
    const card = approvalList(db)[0]!;
    approvalDecisionVer(db, card.id, "onayla");
    // teslim hiçbir şey yapmadan "tamam" der (eski #42 davranışı: başka dal teslim edildi)
    await approvalTick(db, {
      ...bag(),
      calistir: async () => ({ ok: true, cikti: "1 commit main'e birleştirildi" }),
    });

    const son = approvalFind(db, card.id)!;
    expect(son.status).toBe("koordinatorde");
    expect(son.result).toMatch(/^land finished but 1 approved commit\(s\) are not in main/);
    expect(son.result).toContain("Never merged");
    expect(outgoing.find((g) => g.rol === "koordinator")?.metin).toContain(
      `approval merge ${card.no}`,
    );
    expect(outgoing.some((g) => g.metin.includes("· birleşti]"))).toBe(false);
  }, 120_000);

  it("koordinatörde kart: uzman bilinçli olarak yeniden sunarsa Ali'ye döner", async () => {
    const wt = open({ kok: root, rol: "calisan1" }, "deneme", "sunum", { kurulum: false });
    writeFileSync(join(wt.yol, "b.txt"), "1\n");
    git(wt.yol, "add", "b.txt");
    git(wt.yol, "commit", "-q", "-m", "First");
    approvalCli(wt.yol, "calisan1", "ac", "--baslik", "X", "--ozet", "Y");
    const card = approvalList(db)[0]!;
    approvalDecisionVer(db, card.id, "onayla");
    writeFileSync(join(wt.yol, "b.txt"), "2\n");
    git(wt.yol, "commit", "-qam", "Second");
    await approvalTick(db, bag());
    expect(approvalFind(db, card.id)!.status).toBe("koordinatorde");
    approvalCli(
      wt.yol,
      "calisan1",
      "ac",
      "--kart",
      String(card.no),
      "--baslik",
      "X2",
      "--ozet",
      "Y2",
    );
    const k = approvalFind(db, card.id)!;
    expect(k.status).toBe("bekliyor");
    expect(k.decision).toBeNull();
    expect(pendingApprovalCount(db)).toBe(1);
    expect(() => approvalCli(wt.yol, "koordinator", "birlestir", String(card.no))).toThrow();
  }, 120_000);

  it("--kart ile yeniden sunum kartın HEAD'ini günceller", async () => {
    const wt = open({ kok: root, rol: "calisan1" }, "deneme", "yeniden", { kurulum: false });
    writeFileSync(join(wt.yol, "b.txt"), "1\n");
    git(wt.yol, "add", "b.txt");
    git(wt.yol, "commit", "-q", "-m", "First");
    approvalCli(wt.yol, "calisan1", "ac", "--baslik", "X", "--ozet", "Y");
    const first = approvalList(db)[0]!.commit;
    writeFileSync(join(wt.yol, "b.txt"), "2\n");
    git(wt.yol, "commit", "-qam", "Second");
    approvalCli(wt.yol, "calisan1", "ac", "--kart", "1", "--baslik", "X", "--ozet", "Y");
    const k = approvalFind(db, 1)!;
    expect(k.commit).not.toBe(first);
    expect(k.commit).toBe(git(wt.yol, "rev-parse", "HEAD"));
    approvalDecisionVer(db, k.id, "onayla");
    await approvalTick(db, bag());
    expect(approvalFind(db, 1)!.status).toBe("onaylandi");
  }, 120_000);

  it("Düzelt: not uzmana gider, kart revizede; --kart ile yeniden sunulur", async () => {
    const wt = open({ kok: root, rol: "calisan2" }, "deneme", "renk", { kurulum: false });
    approvalCli(wt.yol, "calisan2", "ac", "--baslik", "Renk", "--ozet", "Panel rengi");
    const card = approvalList(db)[0]!;
    expect(() => approvalDecisionVer(db, card.id, "duzelt", " ")).toThrow("Düzeltme notu");
    approvalDecisionVer(db, card.id, "duzelt", "Mevcut paleti kullan");
    await approvalTick(db, bag());
    expect(approvalFind(db, card.id)!.status).toBe("revizede");
    expect(outgoing[0]).toEqual({
      rol: "calisan2",
      metin: expect.stringContaining("Mevcut paleti kullan"),
    });
    expect(outgoing[0]!.metin).toContain(`approval open --card ${card.no}`);

    expect(
      approvalCli(
        wt.yol,
        "calisan2",
        "ac",
        "--kart",
        String(card.no),
        "--baslik",
        "Renk v2",
        "--ozet",
        "Mevcut palet",
      ),
    ).toContain(`Resubmitted: approval #${card.no}`);
    expect(approvalFind(db, card.id)).toMatchObject({
      status: "bekliyor",
      title: "Renk v2",
      decision: null,
    });
  }, 120_000);

  it("sohbetten verilen karar CLI ile karta işlenir: onay duzelt|reddet|onayla <no>", async () => {
    const wt = open({ kok: root, rol: "calisan3" }, "deneme", "ofis", { kurulum: false });
    approvalCli(wt.yol, "calisan3", "ac", "--baslik", "Ofis", "--ozet", "Sahne");
    const card = approvalList(db)[0]!;
    // not zorunlu; bilinmeyen kart hata
    expect(() => approvalCli(wt.yol, "koordinator", "duzelt", String(card.no))).toThrow();
    expect(() => approvalCli(wt.yol, "koordinator", "onayla", "999")).toThrow();
    expect(
      approvalCli(wt.yol, "koordinator", "duzelt", String(card.no), "Kol animasyonu bozuk"),
    ).toContain(`#${card.no} duzelt: recorded (status: revizede)`);
    await approvalTick(db, bag());
    expect(approvalFind(db, card.id)).toMatchObject({
      status: "revizede",
      note: "Kol animasyonu bozuk",
    });
    expect(outgoing[0]).toEqual({
      rol: "calisan3",
      metin: expect.stringContaining("Kol animasyonu bozuk"),
    });
    // revizedeki karta yeni karar verilemez; yeniden sunulunca verilebilir
    expect(() => approvalCli(wt.yol, "koordinator", "reddet", String(card.no), "x")).toThrow();
    approvalCli(
      wt.yol,
      "calisan3",
      "ac",
      "--kart",
      String(card.no),
      "--baslik",
      "Ofis v2",
      "--ozet",
      "Sahne",
    );
    expect(approvalCli(wt.yol, "koordinator", "reddet", String(card.no), "Gerek", "yok")).toContain(
      "reddet",
    );
    expect(approvalFind(db, card.id)).toMatchObject({ decision: "reddet", note: "Gerek yok" });
  }, 120_000);

  it("onay kapat: koordinatörde kart işlem yapmadan kapanır; ret değil, profile yazılmaz, açıklarda görünmez", async () => {
    const wt = open({ kok: root, rol: "calisan1" }, "deneme", "kapat", { kurulum: false });
    writeFileSync(join(wt.yol, "a.txt"), "dal\n");
    git(wt.yol, "commit", "-qam", "Dal değişikliği");
    approvalCli(wt.yol, "calisan1", "ac", "--baslik", "Zaten girdi", "--ozet", "Deneme");
    writeFileSync(join(mainDir, "a.txt"), "main\n");
    git(mainDir, "commit", "-qam", "Main değişikliği");
    const card = approvalList(db)[0]!;
    approvalDecisionVer(db, card.id, "onayla");
    await approvalTick(db, bag());
    expect(approvalFind(db, card.id)!.status).toBe("koordinatorde");
    const profileBefore = readFileSync(join(root, "veri", "ali-profili.md"), "utf8");

    // neden zorunlu
    expect(() => approvalCli(mainDir, "koordinator", "kapat", String(card.no))).toThrow();
    const output = approvalCli(
      mainDir,
      "koordinator",
      "kapat",
      String(card.no),
      "önizlemede zaten var",
    );
    expect(output).toContain(`#${card.no} closed`);

    const k = approvalFind(db, card.id)!;
    expect(k.status).toBe("kapandi");
    expect(k.result).toBe("Kapatıldı: önizlemede zaten var");
    expect(approvalList(db).map((x) => x.no)).not.toContain(card.no); // "sürüyor" değil
    expect(approvalList(db, { hepsi: true }).map((x) => x.no)).toContain(card.no);
    expect(pendingApprovalCount(db)).toBe(0);
    expect(readFileSync(join(root, "veri", "ali-profili.md"), "utf8")).toBe(profileBefore);
    expect(readFileSync(join(mainDir, "a.txt"), "utf8")).toBe("main\n"); // birleştirme yok
    // kapalı kart yeniden kapanmaz, işleyici de dokunmaz
    expect(() => approvalCli(mainDir, "koordinator", "kapat", String(card.no), "x")).toThrow();
    expect(await approvalTick(db, bag())).toBe(0);
  }, 180_000);

  it("Reddet: neden profile yazılır, uzmana bildirilir", async () => {
    const k = approvalOpen(db, {
      baslik: "Pastel tema",
      ozet: "Yeni renkler",
      eylem: "bilgi",
      rol: "calisan2",
      proje: "sistem",
    });
    approvalDecisionVer(db, k.id, "reddet", "Pastel istemiyorum; mevcut palet");
    await approvalTick(db, { ...bag(), simdi: () => new Date("2026-10-08T10:00:00Z") });
    expect(approvalFind(db, k.id)!.status).toBe("reddedildi");
    const profile = readFileSync(join(root, "veri", "ali-profili.md"), "utf8");
    expect(profile).toContain("## Retler (Onaylar sayfası)");
    expect(profile).toContain(
      "- 2026-10-08 · Rejected [sistem]: Pastel tema — Pastel istemiyorum; mevcut palet",
    );
    expect(outgoing[0]?.rol).toBe("calisan2");
    // ikinci ret aynı başlığın altına eklenir
    const k2 = approvalOpen(db, { baslik: "İkinci", ozet: "x", eylem: "bilgi" });
    approvalDecisionVer(db, k2.id, "reddet", "neden 2");
    addProfileReject(
      join(root, "veri", "ali-profili.md"),
      approvalFind(db, k2.id)!,
      new Date("2026-10-08"),
    );
    expect(
      readFileSync(join(root, "veri", "ali-profili.md"), "utf8").match(/## Retler/g),
    ).toHaveLength(1);
  });

  it("yayın kartı: Onayla kartta görünen komutu çalıştırır; komutsuz yayın kartı açılamaz", async () => {
    expect(() => approvalOpen(db, { baslik: "Yayın", ozet: "x", eylem: "yayinla" })).toThrow(
      "yayin-komutu",
    );
    const k = approvalOpen(db, {
      baslik: "Siteyi yayınla",
      ozet: "Render yerleşimi",
      eylem: "yayinla",
      risk: 2,
      yayinKomutu: "node -e \"console.log('yayin-tamam')\"",
    });
    approvalDecisionVer(db, k.id, "onayla");
    await approvalTick(db, bag());
    const son = approvalFind(db, k.id)!;
    expect(son.status).toBe("onaylandi");
    expect(son.result).toContain("yayin-tamam");
    expect(outgoing[0]?.rol).toBe("koordinator"); // rol yok: koordinatöre
  }, 60_000);

  it("asılı kalan tur yalnız kendi veritabanını kilitler (zaman aşımı sonraki testleri düşürmez)", async () => {
    // Eski modül düzeyi bayrak: bir turun teslimi asılınca diğer tüm turlar 0 dönüyordu.
    let release!: () => void;
    const pending = new Promise<{ ok: boolean; cikti: string }>((ok) => {
      release = () => ok({ ok: true, cikti: "yayin-tamam" });
    });
    const k = approvalOpen(db, {
      baslik: "Asılı yayın",
      ozet: "x",
      eylem: "yayinla",
      risk: 2,
      yayinKomutu: "node -e 0",
    });
    approvalDecisionVer(db, k.id, "onayla");
    const hung = approvalTick(db, { ...bag(), calistir: () => pending });
    expect(await approvalTick(db, bag())).toBe(0); // aynı DB'de tek tur korunur

    const other = openDatabase({
      path: join(root, "veri", "diger.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    try {
      const k2 = approvalOpen(other.db, {
        baslik: "Başka",
        ozet: "x",
        eylem: "bilgi",
        rol: "calisan2",
      });
      approvalDecisionVer(other.db, k2.id, "reddet", "neden");
      expect(await approvalTick(other.db, bag())).toBe(1);
      expect(approvalFind(other.db, k2.id)!.status).toBe("reddedildi");
    } finally {
      other.sqlite.close();
    }
    release();
    expect(await hung).toBe(1);
    expect(approvalFind(db, k.id)!.status).toBe("onaylandi");
  });

  it("CLI ana checkout'tan birleştirme kartı açmaz", () => {
    expect(() => approvalCli(mainDir, "calisan1", "ac", "--baslik", "x", "--ozet", "y")).toThrow();
    expect(approvalList(db)).toEqual([]);
  });
});
