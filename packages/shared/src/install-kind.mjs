// Kurulum tipi (Mensyn): uygulama içi mod düğmesi yok, tip kurulum biçiminden anlaşılır.
//   user        sürüm klasörü düzeni (`system` → `core\vX`): çekirdek kilitli, güncelleme imzalı etiketten
//   developer   `system` gerçek git checkout'u: her şey açık; "Mensyn'e öner" ve "Ana depodan güncelle"
//   maintainer  geliştirici kurulumu + sürüm imza anahtarı bu makinede ve depodaki allowed_signers'ta:
//               ana depo (Yönetici); yalnız "Sürüm çıkar"
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { corePaths, isCoreLayout, SIGNERS_FILE } from "./core-version.mjs";

/** Sürüm imza anahtarının (özel) yolu: MENSYN_RELEASE_KEY, yoksa ~/.ssh/mensyn-release. */
export function releaseKeyPath(env = process.env) {
  return env.MENSYN_RELEASE_KEY || join(homedir(), ".ssh", "mensyn-release");
}

/** "ssh-ed25519 AAAA… yorum" → "ssh-ed25519 AAAA…" @param {string} line */
const keyPart = (line) => {
  const m = /(ssh-[a-z0-9-]+|ecdsa-[a-z0-9-]+|sk-[a-z0-9@.-]+)\s+([A-Za-z0-9+/=]+)/.exec(line);
  return m ? `${m[1]} ${m[2]}` : null;
};

/**
 * Bu makinedeki imza anahtarı depodaki allowed_signers'ta mı. Değilse null; öyleyse anahtar yolu.
 * @param {string} systemDir @param {NodeJS.ProcessEnv} [env]
 */
export function releaseKey(systemDir, env = process.env) {
  const key = releaseKeyPath(env);
  const pub = `${key}.pub`;
  const signers = join(systemDir, SIGNERS_FILE);
  if (!existsSync(key) || !existsSync(pub) || !existsSync(signers)) return null;
  const mine = keyPart(readFileSync(pub, "utf8"));
  if (!mine) return null;
  const listed = readFileSync(signers, "utf8")
    .split(/\r?\n/)
    .some((l) => !l.trim().startsWith("#") && keyPart(l) === mine);
  return listed ? key : null;
}

/**
 * @param {string} root Workspace kökü (`system`in üstü)
 * @param {{ env?: NodeJS.ProcessEnv }} [o]
 * @returns {"user" | "developer" | "maintainer"}
 */
export function installKind(root, o = {}) {
  if (isCoreLayout(root)) return "user";
  return releaseKey(corePaths(root).system, o.env) ? "maintainer" : "developer";
}
