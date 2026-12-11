// Onay kartı kararlarını işler (Onaylar sayfası, 2026-10-08). Web yalnız kararı yazar; burada:
//   Onayla + birlestir → kartı açan rolün worktree'sinde `calisma teslim --onayli <kart HEAD'i> --dal <kart dalı>`
//     (worktree başka dala geçmişse kartın dalı ayrı worktree'de teslim edilir; sonunda onaylı commit main'de
//     değilse kart "birleşti" olmaz, koordinatöre düşer — #42) (ayrı süreç:
//     testler dakikalar sürebilir, koordinatör döngüsü kilitlenmesin). Olmazsa (çakışma, kontrol hatası,
//     onaydan sonra eklenen commit, worktree yok) kart kullanıcıya dönmez: "koordinatorde" olur, koordinatöre
//     ayrıntılı mesaj gider; koordinatör düzeltip `onay birlestir <n>` ile tamamlar (cli/approval.ts).
//   Onayla + yayinla   → kartta görünen yayın komutu (Direktör'ün açık onayı bu tık)
//   Onayla + bilgi     → yalnız "görüldü"
//   Düzelt             → not kartı açan uzmana iletilir, kart "revizede"
//   Reddet             → neden kullanıcı profiline satır olarak eklenir, uzmana iletilir
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  toProcessApprovals,
  approvalProcessed,
  approvalCoordinatorHandOver,
  type Db,
  type ApprovalCard,
} from "@workspace/db";
import { envBoth, roleIdentity, teamPaths } from "@workspace/shared";
import { FAILING_TITLE, FLAKY_PREFIX, outsideMain, unapprovedCommits, movedWorktree } from "./work";
import { stampApproval } from "./draft-cleanup";
import { repoRoot } from "./env";
import { address } from "@workspace/shared";
import { pickText, uiLanguage } from "./ui-language";

export interface CommandOutput {
  ok: boolean;
  cikti: string;
}

export interface ApprovalHandlerDependencies {
  /** Çalışma alanı kökü (calisma CLI'ına WORKSPACE_ROOT olarak gider). */
  kok: string;
  /** Kullanıcı profili (teamPaths(kok).profile). */
  profil: string;
  /** Ekibe mesaj (terminal ya da koordinatör oturumu); false = ulaşılamadı. */
  /**
   * `acan`: kartı açan rol; koordinatöre giden mesaj o rolün işini veren koordinatörün oturumuna
   * gider (iş sahibi kaydı), kayıt yoksa `proje` oturumuna.
   */
  gonder: (role: string, text: string, project?: string | null, opener?: string | null) => boolean;
  /** Kabuk/komut çalıştırıcı; testlerde değiştirilebilir. */
  calistir?: (args: {
    komut: string;
    argv: string[];
    cwd: string;
    env?: NodeJS.ProcessEnv;
  }) => Promise<CommandOutput>;
  log?: (info: Record<string, unknown>, message: string) => void;
  /** Onaylı HEAD'den sonra dala eklenen commit'ler + dalın şimdiki HEAD'i; testlerde değiştirilebilir. */
  onaysiz?: (
    worktree: string,
    approved: string,
    branch?: string,
  ) => { head: string; commits: string[] };
  /** Birleşmeden sonra: kartın commit'inin main'de olmayan değişiklikleri; testlerde değiştirilebilir. */
  outsideMain?: (worktree: string, end: string) => string[];
  /**
   * Kart onaylandı (birleşti / yayınlandı / görüldü): kartı açan rolün işi defterde kapanır. Hata
   * kartı bozmaz (günlüğe düşer).
   */
  closeTask?: (card: ApprovalCard) => void;
  simdi?: () => Date;
}

const COORDINATOR = "koordinator";
/** Onaylı birleştirmenin teslim sırasında en çok bekleyeceği süre (runProcess 60 dk sınırı içinde). */
const LAND_QUEUE_LIMIT_MS = 30 * 60_000;
const OUTPUT_LIMIT = 1500;

/** Varsayılan çalıştırıcı: alt süreç, stdout+stderr birleşik; 20 dk sınır. */
export function runProcess(args: {
  komut: string;
  argv: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
}): Promise<CommandOutput> {
  return new Promise((done) => {
    let output = "";
    const p = spawn(args.komut, args.argv, {
      cwd: args.cwd,
      env: { ...process.env, ...args.env },
      windowsHide: true,
      shell: args.argv.length === 0, // tek dizge kabuk komutu (yayın betiği)
    });
    const add = (b: Buffer) => {
      output = (output + b.toString("utf8")).slice(-20_000);
    };
    p.stdout?.on("data", add);
    p.stderr?.on("data", add);
    // teslim sırada bekleyebilir (LAND_QUEUE_LIMIT_MS) + kendi kontrolleri
    const duration = setTimeout(() => p.kill(), 60 * 60_000);
    p.on("error", (e) => {
      clearTimeout(duration);
      done({ ok: false, cikti: String(e) });
    });
    p.on("close", (code) => {
      clearTimeout(duration);
      done({ ok: code === 0, cikti: output.trim() });
    });
  });
}

/** `calisma` CLI'ı (bin/work ile aynı giriş): node + tsx + src/cli/work.ts */
export function workCommand(...args: string[]): { komut: string; argv: string[] } {
  return {
    komut: process.execPath,
    argv: [
      resolve(repoRoot, "node_modules", "tsx", "dist", "cli.mjs"),
      resolve(repoRoot, "apps", "coordinator", "src", "cli", "work.ts"),
      ...args,
    ],
  };
}

/** Varsayılan: git ile (calisma.ts ile aynı denetim). */
export function auditUnapproved(
  worktree: string,
  approved: string,
  branch = "HEAD",
): { head: string; commits: string[] } {
  const head = spawnSync("git", ["rev-parse", branch], {
    cwd: worktree,
    encoding: "utf8",
    windowsHide: true,
  });
  if (head.status !== 0) throw new Error(`git rev-parse ${branch}: ${head.stderr}`);
  return {
    head: head.stdout.trim(),
    commits: unapprovedCommits(worktree, approved, undefined, branch),
  };
}

const short = (s: string) => (s.length > OUTPUT_LIMIT ? `…${s.slice(-OUTPUT_LIMIT)}` : s);

/**
 * Teslim çıktısının karta ve mesaja giden özeti. Düşen testler bloğu (calisma.ts DUSEN_BASLIGI) ve
 * kararsız test satırları kesilip kaybolmasın diye başa alınır; ardından çıktının sonu.
 */
export function submitSummary(output: string): string {
  const flaky = output.split(/\r?\n/).filter((l) => l.startsWith(FLAKY_PREFIX));
  const i = output.lastIndexOf(`\n${FAILING_TITLE} (`);
  const failing =
    i >= 0
      ? output
          .slice(i + 1)
          .trim()
          .slice(0, 2500)
      : "";
  const remaining = i >= 0 ? output.slice(0, i) : output;
  return [failing, flaky.join("\n"), short(remaining.trim())].filter(Boolean).join("\n\n");
}

/** Ret nedenini profile yazar (koordinatörün "her ret sonrası satır ekle" kuralı). */
export function addProfileReject(profile: string, card: ApprovalCard, now: Date): void {
  const day = now.toISOString().slice(0, 10);
  const title = "## Retler (Onaylar sayfası)";
  const text = existsSync(profile) ? readFileSync(profile, "utf8") : "";
  const project = card.project ? ` [${card.project}]` : "";
  const line = `- ${day} · Rejected${project}: ${card.title} — ${card.note ?? ""}`.trim();
  const onEk = text.includes(title)
    ? ""
    : `${text.endsWith("\n") || !text ? "" : "\n"}\n${title}\n`;
  appendFileSync(profile, `${onEk}${line}\n`, "utf8");
}

// Tek tur kilidi veritabanı başınadır: üretimde tek DB var (davranış aynı). Modül düzeyinde tek bayrak
// iken bir testin turu zaman aşımına uğrayınca bayrak açık kalıyor, aynı işçideki sonraki testlerin
// turları hiçbir kartı işlemeden 0 dönüyordu (land'de 1 yavaş test → 13 düşen test).
const busyDbs = new WeakSet<Db>();
let activeTicks = 0;

/** Onaylı bir birleştirme (calisma teslim) sürüyor mu? Canlı güncelleme bunu kesmesin. */
export const approvalProcessing = () => activeTicks > 0;

/**
 * Bekleyen kararları sırayla işler. Aynı anda tek tur (uzun teslim sürerken yeni tur başlamaz).
 * Dönüş: işlenen kart sayısı.
 */
export async function approvalTick(db: Db, d: ApprovalHandlerDependencies): Promise<number> {
  if (busyDbs.has(db)) return 0;
  busyDbs.add(db);
  activeTicks++;
  try {
    let n = 0;
    for (const card of toProcessApprovals(db)) {
      await processCard(db, card, d);
      n++;
    }
    return n;
  } finally {
    busyDbs.delete(db);
    activeTicks--;
  }
}

function forward(d: ApprovalHandlerDependencies, card: ApprovalCard, text: string): string {
  // koordinatöre giden mesaj kartın projesinin oturumuna (proje oturumu yoksa genel)
  const target = card.role || COORDINATOR;
  if (d.gonder(target, text, card.project)) return target;
  if (
    target !== COORDINATOR &&
    d.gonder(COORDINATOR, `[${target} closed] ${text}`, card.project, card.role)
  )
    return COORDINATOR;
  return "";
}

async function processCard(
  db: Db,
  oldCard: ApprovalCard,
  d: ApprovalHandlerDependencies,
): Promise<void> {
  // Genel çalışanlara geçişten önce açılan kart: eski uzman adı ve taşınmış worktree yolu yeniye çevrilir.
  const card: ApprovalCard = {
    ...oldCard,
    role: oldCard.role ? roleIdentity(oldCard.role) : oldCard.role,
    worktree: oldCard.worktree ? movedWorktree(oldCard.worktree) : oldCard.worktree,
  };
  const now = d.simdi?.() ?? new Date();
  const run = d.calistir ?? runProcess;
  const n = card.no;
  const lang = uiLanguage(db);
  const L = (en: string, tr: string) => pickText(lang, { en, tr });
  const finish = (status: Parameters<typeof approvalProcessed>[2], result: string) => {
    approvalProcessed(db, card.id, status, result, now);
    d.log?.({ no: n, durum: status }, "approval processed");
    if (status === "onaylandi" && card.role && card.role !== COORDINATOR) {
      try {
        d.closeTask?.(card);
      } catch (e) {
        d.log?.({ no: n, err: String(e) }, "could not close the task ledger entry");
      }
    }
  };

  if (card.decision === "duzelt") {
    const recipient = forward(
      d,
      card,
      `[Onay #${n} · düzelt] ${address()}'s note on "${card.title}": ${card.note}. ` +
        `Fix it, do your self-assessment and present the same card again: \`approval open --card ${n} …\` (other fields the same).`,
    );
    finish(
      "revizede",
      recipient
        ? L(`Note forwarded: @${recipient}`, `Not iletildi: @${recipient}`)
        : L("Note could not be forwarded (team is closed).", "Not iletilemedi (ekip kapalı)."),
    );
    return;
  }

  if (card.decision === "reddet") {
    try {
      addProfileReject(d.profil, card, now);
    } catch (e) {
      d.log?.({ err: String(e) }, "could not write the profile");
    }
    const recipient = forward(
      d,
      card,
      `[Onay #${n} · reddedildi] "${card.title}" — reason: ${card.note}. Written to the profile; ` +
        `do not present the same approach again; in the next task switch to a new branch with \`work open <repo> <new-topic>\`.`,
    );
    finish(
      "reddedildi",
      L(
        `Written to the profile.${recipient ? ` Notified: @${recipient}` : ""}`,
        `Profile yazıldı.${recipient ? ` Bildirildi: @${recipient}` : ""}`,
      ),
    );
    return;
  }

  // onayla
  // Onaylanan işin taslak klasörü damgalanır: 7 gün sonra taslak temizliği siler.
  const stamp = () => {
    try {
      stampApproval(teamPaths(d.kok).scratch, card.preview, now);
    } catch (e) {
      d.log?.({ err: String(e) }, "could not stamp the draft");
    }
  };

  if (card.action === "bilgi") {
    stamp();
    finish("onaylandi", L("Seen.", "Görüldü."));
    forward(d, card, `[Onay #${n} · görüldü] "${card.title}" — ${address()} approved.`);
    return;
  }

  if (card.action === "yayinla") {
    const r = await run({ komut: card.publishCommand!, argv: [], cwd: card.worktree || d.kok });
    if (r.ok) {
      stamp();
      finish("onaylandi", `${L("Published.", "Yayınlandı.")}\n${short(r.cikti)}`);
      forward(
        d,
        card,
        `[Onay #${n} · yayınlandı] "${card.title}" — ${address()} approved, the publish command succeeded.`,
      );
    } else {
      finish(
        "hata",
        `${L("Publish command failed:", "Yayın komutu başarısız:")}\n${short(r.cikti)}`,
      );
      forward(d, card, `[Onay #${n} · yayın HATA] "${card.title}": ${short(r.cikti)}`);
    }
    return;
  }

  // birlestir: kartı açan rolün worktree'sinde work land (calisma teslim). Olmazsa kart koordinatöre geçer.
  const handOver = (reason: string, raw: string) => {
    const detail = submitSummary(raw);
    approvalCoordinatorHandOver(db, card.id, `${reason}\n${detail}`.trim(), now);
    d.log?.(
      { no: n, sebep: reason, ayrinti: detail },
      "approved merge did not happen; with the coordinator",
    );
    const place = [
      card.worktree && `Worktree: ${card.worktree}`,
      card.branch && `Branch: ${card.branch}`,
      card.role && `Opened by: @${card.role}`,
    ]
      .filter(Boolean)
      .join(" · ");
    d.gonder(
      COORDINATOR,
      `[Onay #${n} · koordinatörde] "${card.title}" — ${address()} approved but it did not merge: ${reason}\n` +
        `${place}\n${detail}\n` +
        `Fix it (or have the agent who opened the card fix it), then \`approval merge ${n}\`. Do not ask ${address()}; the approval stands.`,
      card.project,
      card.role,
    );
    if (card.role && card.role !== COORDINATOR) {
      d.gonder(
        card.role,
        `[Onay #${n} · koordinatörde] "${card.title}" was approved but did not merge (${reason}). ` +
          `The coordinator is fixing it; if they direct you, fix it in your worktree. Do not present the card again.`,
      );
    }
  };
  if (!card.worktree || !existsSync(card.worktree)) {
    handOver(L("worktree not found", "worktree bulunamadı"), card.worktree ?? "(none)");
    return;
  }
  // Teslim edilen, kartın kayıtlı dalıdır; worktree'de o an açık dal değil (#42).
  const branch = card.branch && card.branch !== "HEAD" ? card.branch : undefined;
  // Onaydan sonra eklenen commit varsa birleştirme yok: koordinatör bakar.
  const onaysiz = (): string[] => {
    if (!card.commit) return [];
    return (d.onaysiz ?? auditUnapproved)(card.worktree!, card.commit, branch).commits;
  };
  try {
    const fresh = onaysiz();
    if (fresh.length) {
      handOver(
        L(
          `${fresh.length} commit(s) were added to the branch after approval`,
          `onaydan sonra dala ${fresh.length} commit eklenmiş`,
        ),
        fresh.join("\n"),
      );
      return;
    }
  } catch (e) {
    handOver(
      L("could not check the approved commit", "onaylı commit denetlenemedi"),
      String(e instanceof Error ? e.message : e),
    );
    return;
  }
  const { komut: command, argv } = workCommand(
    "teslim",
    ...(card.commit ? ["--onayli", card.commit] : []),
    ...(branch ? ["--dal", branch] : []),
  );
  const r = await run({
    komut: command,
    argv,
    cwd: card.worktree,
    env: {
      ...envBoth("WORKSPACE_ROOT", "WORKSPACE_KOK", d.kok),
      ...(card.role ? envBoth("WORKSPACE_ROLE", "WORKSPACE_ROL", card.role) : {}),
      // teslim sırası ilerledikçe bekler (work.ts LOCK_WAIT_TOTAL_MS); bu sürecin 60 dk sınırı
      // dolmadan, kontrollere zaman bırakarak temiz hatayla vazgeçsin
      LAND_LOCK_WAIT_TOTAL_MS: String(LAND_QUEUE_LIMIT_MS),
    },
  });
  if (r.ok) {
    // Son denetim: kartın onaylı commit'i (yoksa dalı) gerçekten main'de mi? Değilse "birleşti" denmez.
    const end = card.commit ?? branch;
    if (end) {
      let missing: string[];
      try {
        missing = (d.outsideMain ?? outsideMain)(card.worktree, end);
      } catch (e) {
        handOver(
          L("could not verify the merge", "birleşme denetlenemedi"),
          String(e instanceof Error ? e.message : e),
        );
        return;
      }
      if (missing.length) {
        handOver(
          L(
            `land finished but ${missing.length} approved commit(s) are not in main`,
            `teslim bitti ama onaylı ${missing.length} commit main'de yok`,
          ),
          `${missing.join("\n")}\n${r.cikti}`,
        );
        return;
      }
    }
    stamp();
    finish("onaylandi", `${L("Merged into main.", "Main'e birleşti.")}\n${submitSummary(r.cikti)}`);
    forward(
      d,
      card,
      `[Onay #${n} · birleşti] "${card.title}" — ${address()} approved, the branch was merged into main.`,
    );
    return;
  }
  // calisma.ts çıktısı İngilizce; eski (Türkçe) çıktılar da tanınır.
  const reason = /unapproved commit|onaysız commit/.test(r.cikti)
    ? L("commits were added to the branch during the land", "teslim sürerken dala commit eklendi")
    : /Conflict|Çakışma/.test(r.cikti)
      ? L("conflict with main", "main ile çakışma")
      : /Check failed|Kontrol başarısız/.test(r.cikti)
        ? L("checks (test/typecheck) did not pass", "kontroller (test/typecheck) geçmedi")
        : L("merge failed", "birleştirme başarısız");
  handOver(reason, r.cikti);
}
