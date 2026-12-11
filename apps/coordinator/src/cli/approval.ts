// onay: ekibin Direktör'e onay kartı açtığı komut (Onaylar sayfası, 2026-10-08).
// Kullanım (dalın worktree'sinde):
//   onay ac --baslik "…" --ozet "…" [--onizleme <yol|url>] [--once <yol>] [--gorsel <yol>]…
//           [--teknik "…"] [--gerekce "…"]
//           [--alternatif "…" ...] [--risk 0|1|2] [--eylem birlestir|yayinla|bilgi]
//           [--yayin-komutu "…"] [--proje <ad>] [--kart <no>]   (--kart: revize sonrası aynı kartı yeniden sun)
//   onay liste [--hepsi]      onay oku      onay goster <no>
//   onay birlestir <no>      (koordinatör: "koordinatorde" kartı düzeltildikten sonra; kullanıcının onayı geçerli,
//                             HEAD denetimi yok, kontroller zorunlu; onaydan sonraki commit'ler kartta listelenir)
//   onay kapat <no> "neden"  (koordinatör: kartı işlem yapmadan kapatır; ret değil, profile yazılmaz)
//   onay onayla|duzelt|reddet <no> ["not"]   (kullanıcı kararı sohbetten verdiyse karta işlenir;
//                                             sonrası Onaylar sayfasındaki tıkla aynı: koordinatör işler)
import { commandArgv } from "@workspace/shared/komut-adlari";
import { execFileSync } from "node:child_process";
import { basename, dirname, resolve } from "node:path";
import {
  alternativeList,
  chatMessages,
  approvalCoordinatorMerged,
  approvalCoordinatorHandOver,
  pendingApprovalSummary,
  approvalOpen,
  approvalFind,
  approvalClose,
  approvalDecisionVer,
  approvalList,
  approvalRefresh,
  openDatabase,
  type ApprovalInput,
  type ApprovalCard,
} from "@workspace/db";
import { envValue, roleIdentity, teamPaths } from "@workspace/shared";
import {
  FLAKY_PREFIX,
  mainCheckout,
  precheck,
  unapprovedCommits,
  writeDuration,
  movedWorktree,
  submit,
  type PrecheckResult,
} from "../work";
import { loadEnv, repoRoot } from "../env";
import { stampApproval } from "../draft-cleanup";
import { pickText, uiLanguage } from "../ui-language";

const HELP = `approval open --title "…" --summary "…" [--preview <path|url>] [--before <path>] [--image <path>]…
        [--details "…"] [--rationale "…"]
        [--alternative "…"]… [--risk 0|1|2] [--action merge|publish|fyi]
        [--publish-command "…"] [--project <name>] [--card <no>]
approval list [--all] | approval read | approval show <no>
approval approve <no> | approval request-changes <no> "note" | approval reject <no> "reason"
approval merge <no>   (coordinator: after fixing a card in the "koordinatorde" state)
approval close <no> "reason"   (coordinator: close without acting; not a rejection)
(The old Turkish command and flag names still work.)`;

const REPEAT = new Set(["alternatif", "gorsel"]);

/** Görsel yolu kartı açan klasöre göre mutlak olur (web önizlemeyi yoldan sunar); adres olduğu gibi. */
function localPath(v: string | undefined): string | null {
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : resolve(process.cwd(), v);
}

function parse(argv: string[]) {
  const flags = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const args: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("--")) {
      args.push(a);
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    const value = next !== undefined && !next.startsWith("--") ? (i++, next) : "";
    if (REPEAT.has(key)) lists.set(key, [...(lists.get(key) ?? []), value]);
    else flags.set(key, value);
  }
  return { args, flags, lists };
}

function fail(message: string): never {
  console.error(`approval: ${message}`);
  process.exit(1);
}

const git = (cwd: string, ...a: string[]) => {
  try {
    return execFileSync("git", a, {
      windowsHide: true,
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};

/** Komutun çalıştığı worktree: kök, dal, kısa commit, depo adı (proje). */
function worktreeInfo(cwd: string) {
  const top = git(cwd, "rev-parse", "--show-toplevel");
  if (!top) return null;
  const path = resolve(top);
  let repo = basename(path);
  try {
    repo = basename(mainCheckout(path));
  } catch {
    /* ana checkout bulunamadı: klasör adı */
  }
  return {
    yol: path,
    dal: git(path, "rev-parse", "--abbrev-ref", "HEAD"),
    commit: git(path, "rev-parse", "HEAD"), // tam SHA: onaylı HEAD denetimi (calisma teslim --onayli)
    depo: repo,
  };
}

/** Kartın teknik bölümüne giden ön kontrol satırı: testin geçtiği main ve dal commit'i. */
export function precheckLine(ok: PrecheckResult): string {
  const k = ok.kontrol;
  const ne =
    k.tur === "yok"
      ? "no checks ran (no check command or no new commit)"
      : k.tur === "onceden"
        ? "checks had already passed on this commit"
        : `${k.tur === "tam" ? "full checks" : "related tests"} passed (${writeDuration(k.sureMs)})`;
  return [
    `Pre-check: ${ok.dal} ${ok.commit.slice(0, 7)} on top of ${ok.main} ${ok.mainCommit.slice(0, 7)} — ${ne}.`,
    ...k.kararsiz.map((t) => `${FLAKY_PREFIX}${t}`),
  ].join("\n");
}

function line(k: ApprovalCard): string {
  const project = k.project ? ` [${k.project}]` : "";
  return `#${k.no} ${k.status.padEnd(10)} risk ${k.risk} ${k.action.padEnd(9)}${project} ${k.title}`;
}

const [command, ...rest] = commandArgv("onay", process.argv.slice(2));
const { args, flags, lists } = parse(rest);
if (!command || command === "--help" || command === "yardim") {
  console.log(HELP);
  process.exit(0);
}

const env = loadEnv();
const { db, sqlite } = openDatabase({ path: env.DB_PATH });
try {
  switch (command) {
    case "ac": {
      const action = flags.get("eylem") || "birlestir";
      const wt = worktreeInfo(process.cwd());
      if (action === "birlestir" && !wt)
        fail("open a merge card in the branch's worktree (this is not a git repository).");
      if (action === "birlestir" && wt && wt.yol === resolve(mainCheckout(wt.yol))) {
        fail(
          "cards cannot be opened from the main checkout; run it in the worktree you opened with `work open`.",
        );
      }
      // Ön kontrol (2026-10-30): dal güncel main üzerine kurulur, kontroller şimdi koşar; onay gelince
      // main ve dal değişmemişse birleşme kontrolsüz olur (calisma.ts kontrolleriKos kaydı).
      let precheckNote: string | null = null;
      if (action === "birlestir" && wt) {
        try {
          const ok = precheck(
            {
              kok: envValue("WORKSPACE_ROOT", "WORKSPACE_KOK") ?? dirname(mainCheckout(repoRoot)),
              rol: flags.get("rol") || envValue("WORKSPACE_ROLE", "WORKSPACE_ROL"),
              log: (s) => console.log(s),
              heavyOrder: true,
            },
            wt.yol,
          );
          wt.commit = ok.commit;
          precheckNote = precheckLine(ok);
        } catch (e) {
          fail(
            `card not opened; the pre-check did not pass. Fix it and try again.\n${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
      const riskStr = flags.get("risk");
      const input: ApprovalInput = {
        baslik: flags.get("baslik") ?? "",
        ozet: flags.get("ozet") ?? "",
        proje: flags.get("proje") || wt?.depo || null,
        onizleme: localPath(flags.get("onizleme")),
        once: localPath(flags.get("once")),
        gorseller: (lists.get("gorsel") ?? [])
          .map((g) => localPath(g))
          .filter((g): g is string => !!g),
        teknik: [flags.get("teknik"), precheckNote].filter(Boolean).join("\n\n") || null,
        gerekce: flags.get("gerekce") || null,
        alternatifler: lists.get("alternatif") ?? [],
        risk: riskStr === undefined || riskStr === "" ? 1 : Number(riskStr),
        eylem: action,
        rol: flags.get("rol") || envValue("WORKSPACE_ROLE", "WORKSPACE_ROL") || null,
        dal: flags.get("dal") || wt?.dal || null,
        commit: wt?.commit || null,
        worktree: wt?.yol ?? null,
        yayinKomutu: flags.get("yayin-komutu") || null,
      };
      const cardNo = flags.get("kart");
      try {
        const k = cardNo ? approvalRefresh(db, cardNo, input) : approvalOpen(db, input);
        if (!k) fail(`#${cardNo} not found`);
        console.log(
          `${cardNo ? "Resubmitted" : "Opened"}: approval #${k.no} — on the Approvals page.`,
        );
      } catch (e) {
        fail(e instanceof Error ? e.message : String(e));
      }
      break;
    }
    case "liste": {
      const l = approvalList(db, { hepsi: !!flags.has("hepsi") });
      console.log(l.length ? l.map(line).join("\n") : "(no approval cards)");
      break;
    }
    case "oku":
      console.log(pendingApprovalSummary(approvalList(db)));
      break;
    case "goster": {
      const k = args[0] ? approvalFind(db, args[0]) : undefined;
      if (!k) fail("card not found");
      const alt = alternativeList(k);
      console.log(
        [
          line(k),
          `Summary: ${k.summary}`,
          k.rationale && `Rationale: ${k.rationale}`,
          alt.length && `Alternatives: ${alt.join(" | ")}`,
          k.preview && `Preview: ${k.preview}`,
          k.branch && `Branch: ${k.branch}${k.commit ? ` (${k.commit.slice(0, 7)})` : ""}`,
          k.note && `Note: ${k.note}`,
          k.result && `Result: ${k.result}`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
      break;
    }
    case "birlestir": {
      const k = args[0] ? approvalFind(db, args[0]) : undefined;
      if (!k) fail(`card not found: ${args[0] ?? "(no number)"}`);
      if (k.status !== "koordinatorde")
        fail(
          `#${k.no} is not with the coordinator (status: ${k.status}); only an approved card whose merge got stuck can be merged.`,
        );
      if (k.action !== "birlestir" || !k.worktree) fail(`#${k.no} is not a merge card.`);
      // geçişten önce açılan kart: taşınmış worktree ve eski uzman adı yeniye çevrilir
      k.worktree = movedWorktree(k.worktree!);
      if (k.role) k.role = roleIdentity(k.role);
      // onaydan sonra eklenenler (koordinatör düzeltmesi): şeffaflık için kartta listelenir
      let corrections: string[] = [];
      try {
        corrections = k.commit
          ? unapprovedCommits(k.worktree, k.commit, undefined, k.branch ?? "HEAD")
          : [];
      } catch {
        corrections = [];
      }
      const lines: string[] = [];
      try {
        const r = submit(
          {
            kok: envValue("WORKSPACE_ROOT", "WORKSPACE_KOK") ?? dirname(mainCheckout(repoRoot)),
            rol: k.role ?? undefined,
            log: (s) => {
              lines.push(s);
              console.log(s);
            },
          },
          k.worktree,
          { kontrol: true, ...(k.branch && k.branch !== "HEAD" ? { dal: k.branch } : {}) },
        );
        lines.push(...r.commits);
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        approvalCoordinatorHandOver(
          db,
          k.id,
          `the coordinator attempt failed too\n${m.slice(-1500)}`,
        );
        fail(`#${k.no} did not merge; the card stays with the coordinator:\n${m}`);
      }
      approvalCoordinatorMerged(db, k.id, corrections, lines.join("\n"));
      try {
        const root = envValue("WORKSPACE_ROOT", "WORKSPACE_KOK") ?? dirname(mainCheckout(repoRoot));
        stampApproval(teamPaths(root).scratch, k.preview, new Date());
      } catch {
        // damga yalnız taslak temizliği için; birleşmeyi etkilemez
      }
      const lang = uiLanguage(db);
      db.insert(chatMessages)
        .values({
          role: "bildirim",
          status: "tamam",
          actions: [],
          content: pickText(lang, {
            en:
              `Approval #${k.no} "${k.title}" merged into main` +
              (corrections.length
                ? ` — the coordinator added ${corrections.length} fix commit(s) (listed on the card).`
                : " — the coordinator retried."),
            tr:
              `Onay #${k.no} "${k.title}" main'e birleşti` +
              (corrections.length
                ? ` — koordinatör ${corrections.length} düzeltme commit'i ekledi (kartta listeli).`
                : " — koordinatör yeniden denedi."),
          }),
        })
        .run();
      console.log(
        `#${k.no} merged${corrections.length ? ` (${corrections.length} coordinator fix(es))` : ""}.`,
      );
      break;
    }
    case "kapat": {
      const k = args[0] ? approvalFind(db, args[0]) : undefined;
      if (!k) fail(`card not found: ${args[0] ?? "(no number)"}`);
      const reason = args.slice(1).join(" ") || flags.get("not") || "";
      if (!reason.trim()) fail(`a closing reason is required: approval close ${k.no} "reason"`);
      const result = approvalClose(db, k.id, reason);
      if (!result) fail(`#${k.no} is already closed (status: ${k.status}).`);
      console.log(`#${result.no} closed: ${reason.trim()}`);
      break;
    }
    case "onayla":
    case "duzelt":
    case "reddet": {
      const k = args[0] ? approvalFind(db, args[0]) : undefined;
      if (!k) fail(`card not found: ${args[0] ?? "(no number)"}`);
      const not = args.slice(1).join(" ") || flags.get("not") || null;
      try {
        const result = approvalDecisionVer(db, k.id, command, not);
        if (!result) fail(`#${k.no} is not open (status: ${k.status}); cannot decide.`);
        console.log(
          `#${result.no} ${command}: recorded (status: ${result.status}). The coordinator will process it.`,
        );
      } catch (e) {
        fail(e instanceof Error ? e.message : String(e));
      }
      break;
    }
    default:
      fail(`unknown command: ${command}\n${HELP}`);
  }
} finally {
  sqlite.close();
}
