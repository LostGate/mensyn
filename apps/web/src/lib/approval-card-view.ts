// Onay kartının istemciye giden hâli (sunucu): görseller önizleme API adresine çevrilir (yalnız izinli,
// var olan dosyalar), dalın değişen dosya sayısı git'ten okunur. Gelen kutusu öğesi ve kart ayrıntısı
// (Gündem paneli, ?kart=N sayfası) aynı görünümü kullanır.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { alternativeList, correctionList, imageList, type ApprovalCard } from "@workspace/db";
import { previewFile, previewType } from "./approvals";
import type { ApprovalCardView, CardMedia } from "./command-center-types";
import { repoFolder } from "./task-result";

type Change = ApprovalCardView["degisiklik"];

/** `git diff --shortstat` satırı → sayılar ("3 files changed, 40 insertions(+), 2 deletions(-)"). */
export function parseShortStat(text: string): Change {
  const n = (re: RegExp) => Number(re.exec(text)?.[1] ?? 0);
  const dosya = n(/(\d+) files? changed/);
  if (!dosya) return null;
  return { dosya, ekleme: n(/(\d+) insertions?\(\+\)/), silme: n(/(\d+) deletions?\(-\)/) };
}

// Canlı akış veriyi sık derler: aynı dal + commit için git bir kez çalışır. Commit'i olmayan kartta dal
// ilerleyebilir, sonuç bir dakika tutulur.
const BRANCH_CACHE_MS = 60_000;
const cache = new Map<string, { at: number; value: Change }>();

function branchChange(dir: string, ref: string, pinned: boolean): Change {
  const key = `${dir}|${ref}`;
  const hit = cache.get(key);
  if (hit && (pinned || Date.now() - hit.at < BRANCH_CACHE_MS)) return hit.value;
  let value: Change = null;
  for (const base of ["main", "master"]) {
    try {
      const out = execFileSync("git", ["diff", "--shortstat", `${base}...${ref}`], {
        cwd: dir,
        windowsHide: true,
        timeout: 4_000,
        stdio: ["ignore", "pipe", "ignore"],
      }).toString();
      value = parseShortStat(out);
      break;
    } catch {
      // ana dal bu adda değil ya da dal yok: sıradakini dene
    }
  }
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

function changeOf(card: ApprovalCard): Change {
  const ref = card.commit ?? card.branch;
  if (!ref || !/^[\w./-]+$/.test(ref)) return null;
  const root = process.env.WORKSPACE_ROOT;
  const dir =
    card.worktree && existsSync(card.worktree)
      ? card.worktree
      : root
        ? repoFolder(root, card.project)
        : null;
  if (!dir || !existsSync(dir)) return null;
  return branchChange(dir, ref, !!card.commit);
}

function media(path: string | null, src: string): CardMedia | null {
  const type = previewType(path);
  if ((type !== "gorsel" && type !== "video") || !previewFile(path)) return null;
  return { src, tur: type };
}

export function approvalCardView(card: ApprovalCard): ApprovalCardView {
  const base = `/api/approval-cards/${card.id}/preview`;
  const gorseller = [
    media(card.preview, base),
    ...imageList(card).map((g, i) => media(g, `${base}?g=${i}`)),
  ].filter((o): o is CardMedia => !!o);
  const type = previewType(card.preview);
  return {
    id: card.id,
    no: card.no,
    title: card.title,
    summary: card.summary,
    project: card.project,
    createdAt: card.createdAt,
    status: card.status,
    action: card.action,
    risk: card.risk,
    role: card.role,
    branch: card.branch,
    commit: card.commit,
    rationale: card.rationale,
    alternatives: alternativeList(card),
    technical: card.technical,
    corrections: correctionList(card),
    publishCommand: card.publishCommand,
    result: card.result,
    note: card.note,
    gorseller,
    once: media(card.before, `${base}?g=once`),
    adres: type === "adres" ? card.preview : null,
    previewPath: card.preview && type !== "adres" && !gorseller.length ? card.preview : null,
    degisiklik: changeOf(card),
  };
}
