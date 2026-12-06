// "Tümünü yenile" düğmesinin sunucu tarafı: mevcut `ekip sifirla hepsi` komutunu --json ile çalıştırır.
// Karar mantığı (devir notu, kirli worktree reddi) komutta; burada yalnız çağrı ve özet var.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { teamLibText } from "./strings-lib";

export interface RefreshSummary {
  yenilenen: string[];
  /** Çalıştığı ya da elinde iş olduğu için önce devir notu istenenler (sonra yenilenir). */
  devir: string[];
  atlanan: { id: string; neden: string }[];
}

export type RefreshResult = ({ ok: true } & RefreshSummary) | { ok: false; hata: string };

/** Sistem deposunun kökü: web sunucusu apps/web'de, testler kökte çalışır. */
export function systemRoot(cwd = process.cwd()): string {
  return existsSync(join(cwd, "apps", "coordinator")) ? cwd : resolve(cwd, "../..");
}

/** Komutun son JSON satırını özete çevirir. */
export function refreshSummary(output: string): RefreshResult {
  const line = output.trim().split(/\r?\n/).at(-1) ?? "";
  try {
    const j = JSON.parse(line) as {
      hata?: string;
      sonuclar?: { id: string; sonuc: string; neden?: string }[];
    };
    if (j.hata) return { ok: false, hata: j.hata };
    if (!Array.isArray(j.sonuclar)) return { ok: false, hata: teamLibText.resultReadFailed };
    return {
      ok: true,
      yenilenen: j.sonuclar.filter((s) => s.sonuc === "sifirlandi").map((s) => s.id),
      devir: j.sonuclar.filter((s) => s.sonuc === "devir").map((s) => s.id),
      atlanan: j.sonuclar
        .filter((s) => s.sonuc === "atlandi")
        .map((s) => ({ id: s.id, neden: s.neden ?? "" })),
    };
  } catch {
    return { ok: false, hata: teamLibText.resultReadFailed };
  }
}

let ongoing: Promise<RefreshResult> | null = null;

/** `ekip sifirla hepsi --json`; aynı anda tek çalıştırma (çift tıklama ikinci kez göndermez). */
export function refreshWholeTeam(
  root = systemRoot(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<RefreshResult> {
  ongoing ??= new Promise<RefreshResult>((done) => {
    execFile(
      process.execPath,
      [
        join(root, "node_modules", "tsx", "dist", "cli.mjs"),
        join(root, "apps", "coordinator", "src", "cli", "team.ts"),
        "sifirla",
        "hepsi",
        "--json",
      ],
      { cwd: root, env, encoding: "utf8", timeout: 60_000, windowsHide: true },
      // Çıkış kodu 2 = bazı üyeler yenilenmedi; sonuç yine de JSON'da.
      (err, out) =>
        done(
          out.trim()
            ? refreshSummary(out)
            : { ok: false, hata: err?.message ?? teamLibText.commandDidNotRun },
        ),
    );
  }).finally(() => {
    ongoing = null;
  });
  return ongoing;
}
