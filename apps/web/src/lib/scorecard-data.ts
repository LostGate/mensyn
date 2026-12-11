// İş karnesi verisi (sunucu): depoların git reflog'ları + rollerin oturum kayıtları. 60 sn önbellek;
// süresi geçen değer hemen döner, yenisi arka planda hesaplanır (sayfa geçişi git'i beklemesin).
import { dataPlaceResolve, stateFile } from "@workspace/shared/yerlesim";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { listChatItems } from "@workspace/db";
import { freshTeamRoles } from "./team-server";
import { getDb } from "./db";
import { getProjects } from "./queries";
import {
  resolveBranchOpening,
  computeScorecard,
  resolveMainReflog,
  sessionUsage,
  chatCorrections,
  singleRepos,
  type ScorecardRow,
  type Delivery,
} from "./scorecard";

export interface Scorecard {
  satirlar: ScorecardRow[];
  /** Taranan depo sayısı. */
  depo: number;
  /** Sohbetten teslimlere bağlanan (tahmini) düzeltme isteği sayısı. */
  sohbetDuzeltme: number;
  hesaplandi: string;
}

const FRESH_MS = 60_000;
let cache: { zaman: number; karne: Scorecard } | null = null;
let ongoing: Promise<Scorecard> | null = null;

export function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((done) => {
    execFile(
      "git",
      args,
      { cwd, encoding: "utf8", timeout: 10_000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
      (err, out) => done(err ? "" : out),
    );
  });
}

/**
 * Sistem deposu (web'in iki üstü) + kayıtlı projeler; yalnızca var olan git depoları. Aynı depo
 * (ör. "workspace" projesi = sistem, ya da bir worktree) ortak .git klasörüne göre bir kez sayılır.
 */
export async function repos(): Promise<{ ad: string; yol: string }[]> {
  const system = resolve(process.cwd(), "../..");
  const candidates = [{ ad: "sistem", yol: system }];
  for (const p of getProjects()) candidates.push({ ad: p.slug, yol: p.repoPath });
  const existing = candidates.filter((d) => existsSync(join(d.yol, ".git")));
  const common = new Map(
    await Promise.all(
      existing.map(async (d) => {
        const dir = await git(d.yol, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
        return [d.yol, dir.trim()] as const;
      }),
    ),
  );
  return singleRepos(existing, (path) => common.get(path) ?? "");
}

/** Rolün şu anki Claude Code oturum kaydı (veri\ekip\oturumlar.json → ~/.claude/projects). */
function sessionRecord(role: string): string | null {
  const db = process.env.DB_PATH;
  if (!db) return null;
  try {
    const map = JSON.parse(
      readFileSync(stateFile(dataPlaceResolve(dirname(db), "ekip"), "oturumlar.json"), "utf8"),
    ) as Record<string, string>;
    const sid = map[role];
    if (!sid) return null;
    const root = join(homedir(), ".claude", "projects");
    for (const d of readdirSync(root)) {
      const f = join(root, d, `${sid}.jsonl`);
      if (existsSync(f)) return f;
    }
  } catch {
    // eşleme ya da klasör yoksa kullanım ölçülmez
  }
  return null;
}

/**
 * Karne: taze önbellek varsa o; süresi geçmişse eski değer hemen döner ve yenisi arka planda
 * hesaplanır; hiç yoksa (ilk açılış) hesap beklenir. Aynı anda tek hesap yürür.
 */
export async function scorecardData(now = Date.now()): Promise<Scorecard> {
  if (cache && now - cache.zaman < FRESH_MS) return cache.karne;
  ongoing ??= compute(now).finally(() => {
    ongoing = null;
  });
  if (cache) {
    ongoing.catch(() => {});
    return cache.karne;
  }
  return ongoing;
}

async function compute(now: number): Promise<Scorecard> {
  const deliveries: Delivery[] = [];
  const opening = new Map<string, number>();
  const ds = await repos();
  // Depolar ve dalları paralel okunur (her biri ayrı git süreci); karneHesapla sırayı kendisi kurar.
  await Promise.all(
    ds.map(async (d) => {
      const main = await git(d.yol, [
        "reflog",
        "show",
        "main",
        "--date=iso-strict",
        "--format=%gd%x09%gs",
      ]);
      const t = resolveMainReflog(d.ad, main);
      deliveries.push(...t);
      await Promise.all(
        [...new Set(t.map((x) => x.dal))].map(async (branch) => {
          const a = resolveBranchOpening(
            await git(d.yol, [
              "reflog",
              "show",
              branch,
              "--date=iso-strict",
              "--format=%gd%x09%gs",
              "--",
            ]),
          );
          if (a !== null) opening.set(`${d.ad}\t${branch}`, a);
        }),
      );
    }),
  );
  const roles = freshTeamRoles().map((r) => r.id);
  const records = new Map<string, string | null>(
    await Promise.all(
      roles.map(async (role) => {
        const f = sessionRecord(role);
        return [role, f ? await readFile(f, "utf8").catch(() => null) : null] as const;
      }),
    ),
  );
  const usage = (role: string, start: number, bit: number) => {
    const j = records.get(role);
    return j ? sessionUsage(j, start, bit) : null;
  };
  // Direktör'ün sohbetteki düzeltme istekleri (tahmini olarak son teslime bağlanır).
  let messages: { zaman: number; metin: string }[] = [];
  try {
    messages = listChatItems(getDb(), 1000)
      .filter((o) => o.kind === "kullanici")
      .map((o) => ({ zaman: Date.parse(o.at), metin: o.text }));
  } catch {
    // sohbet tablosu yoksa yalnızca yeniden teslimler sayılır
  }
  const chatCorrection = chatCorrections(messages, deliveries, roles);
  const scorecard: Scorecard = {
    satirlar: computeScorecard({
      roller: roles,
      teslimler: deliveries,
      acilis: opening,
      kullanim: usage,
      sohbetDuzeltme: chatCorrection,
      simdi: now,
    }),
    sohbetDuzeltme: [...chatCorrection.values()].reduce((a, b) => a + b, 0),
    depo: ds.length,
    hesaplandi: new Date(now).toISOString(),
  };
  cache = { zaman: now, karne: scorecard };
  return scorecard;
}
