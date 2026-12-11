// Klasör yerleşimi (İngilizceye geçiş, onay #175): eski Türkçe klasör adları → yeni adlar ve çözümleyici.
// Kod yolları eski adlarla yazılır, `yerCoz` her parçada diskte hangisi varsa onu seçer: yeni ad varsa
// yeni, yoksa eski; ikisi de yoksa düzene bakar (`<kök>\data` varsa taşınmış düzen → yeni ad). Böylece
// taşıma öncesi ve sonrası düzende aynı kod çalışır. Taşıma betiği: scripts/folder-move.mjs.
// Düz JS ve node:fs'i içe aktarmaz (web paketine de girer): fs ve path process.getBuiltinModule ile;
// tarayıcıda dosya sistemi yoksa eski adlar döner.

/**
 * @typedef {{ yeni: string, ertelendi?: string, not?: string, wave?: number }} KlasorTanimi
 * ertelendi: bu adımda taşınmaz (gerekçe); çözümleyici eski adı kullanır.
 * wave: 3 = veri dosyası/klasör adları dalgası (scripts/data-migrate.mjs taşır; folder-move.mjs dokunmaz).
 */

/**
 * Workspace köküne göre eski yol (parçalar `/` ile) → yeni son parça. Proje içi yollar `proje:` önekli.
 * @type {Record<string, KlasorTanimi>}
 */
export const FOLDERS = {
  // Kök
  veri: { yeni: "data" },
  araclar: { yeni: "tools" },
  // İkinci geçiş (2026-12-04): kök depolar ve worktree'ler. `merkez` boştu, geçişte silinir.
  sistem: { yeni: "system" },
  projeler: { yeni: "projects" },
  ".calisma": { yeni: ".worktrees", not: ".worktrees\\<rol>\\<depo>" },
  depo: { yeni: "backup", not: "günlük yedek (git dışı büyük dosyalar)" },
  // veri\
  "veri/beyin": { yeni: "knowledge" },
  "veri/beyin/kurallar": { yeni: "rules" },
  "veri/beyin/kurallar/is-turleri": { yeni: "playbooks" },
  "veri/beyin/dersler": { yeni: "lessons" },
  "veri/beyin/kaynaklar": { yeni: "sources" },
  "veri/beyin/kimlik": { yeni: "identity" },
  "veri/beyin/kimlik/yonetici-profili.md": { yeni: "owner-profile.md" },
  "veri/beyin/kimlik/tasarim-kurallari.md": { yeni: "design-rules.md" },
  "veri/beyin/projeler": { yeni: "projects" },
  "veri/beyin/referanslar": { yeni: "references" },
  "veri/beyin/sinav": { yeni: "evals" },
  "veri/beyin/BEYIN-NASIL.md": { yeni: "README.md" },
  "veri/gecici": { yeni: "temp" },
  "veri/referanslar": { yeni: "references" },
  "veri/referanslar/cita": { yeni: "bars" },
  "veri/ciktilar": { yeni: "outputs" },
  "veri/arsiv": { yeni: "archive" },
  "veri/yedek": { yeni: "backups" },
  "veri/gelen-kutusu": { yeni: "inbox" },
  "veri/ekip": { yeni: "team" },
  "veri/koordinator": { yeni: "coordinator" },
  "veri/kullanim": { yeni: "usage" },
  "veri/sohbet": { yeni: "chat" },
  "veri/onbellek": { yeni: "cache" },
  "veri/sirlar": { yeni: "secrets" },
  "veri/gizli": { yeni: "private" },
  "veri/makineler": { yeni: "machines" },
  "veri/modeller": { yeni: "models" },
  "veri/yuklemeler": { yeni: "uploads" },
  "veri/ekran": { yeni: "screenshots" },
  "veri/ses-kayit": { yeni: "voice-recordings" },
  "veri/ses-onbellek": { yeni: "voice-cache" },
  "veri/ses-kayit-olcum": { yeni: "voice-metrics" },
  "veri/araclar": { yeni: "tools" },
  "veri/tasima": { yeni: "migrations" },
  "veri/video-kutuphanesi": { yeni: "video-library" },
  "veri/claude-surumleri": { yeni: "claude-versions" },
  "veri/uyanma-kayit": { yeni: "wake-log" },
  "veri/nazik.json": { yeni: "throttle.json" },
  "veri/nazik-gecmis.jsonl": { yeni: "throttle-history.jsonl" },
  "veri/nazik-log": { yeni: "throttle-log" },
  "veri/nazik-sira": { yeni: "throttle-queue" },
  "veri/yonetici-profili.md": { yeni: "owner-profile.md" },
  "veri/tasarim-kurallari.md": { yeni: "design-rules.md" },
  "veri/teslim-kaydi.json": { yeni: "deliverables-log.json" },
  "veri/kurulum.json": { yeni: "setup.json" },
  // Proje içi (her proje deposu ve sistem deposu)
  "proje:teslim": { yeni: "deliverables" },
  // Proje hafızası: depolarda git'e izli; geçiş her depoda `git mv` ile commit'ler (taşıma betiği atlar).
  "proje:.hafiza": { yeni: ".memory" },
  "proje:.hafiza/kimlik.md": { yeni: "identity.md" },
  "proje:.hafiza/durum.md": { yeni: "status.md" },
  "proje:.hafiza/teknik.md": { yeni: "technical.md" },
  "proje:.hafiza/kararlar.md": { yeni: "decisions.md" },
  "proje:.hafiza/notlar.md": { yeni: "notes.md" },
  "proje:.hafiza/sohbet-ozeti.md": { yeni: "chat-summary.md" },
  "proje:.hafiza/varliklar.md": { yeni: "assets.md" },
  // Üçüncü dalga (2026-12-04): kodun veri klasöründe kendi yarattığı dosya ve klasör adları. Soğuk
  // başlangıçta scripts/data-migrate.mjs taşır; o zamana dek kod iki adı da okur (çözümleyici).
  // Kanca dosyaları (`*-kancasi.mjs`) bilerek yok: kodda üretilir, eski ad tek satırlık yönlendirmedir.
  // `veri/beyin/**` bilgi deposunun (ayrı git deposu) dalıyla taşınır; veri taşıması dokunmaz.
  "veri/ekip/is-defteri.json": { yeni: "task-ledger.json", wave: 3 },
  "veri/ekip/is-sahipleri.json": { yeni: "task-owners.json", wave: 3 },
  "veri/ekip/oturumlar.json": { yeni: "sessions.json", wave: 3 },
  "veri/ekip/roller.json": { yeni: "roles.json", wave: 3 },
  "veri/ekip/farkindalik.json": { yeni: "awareness.json", wave: 3 },
  "veri/ekip/kapanis-anlik.json": { yeni: "shutdown-snapshot.json", wave: 3 },
  "veri/ekip/kapi-istek.json": { yeni: "gate-request.json", wave: 3 },
  "veri/ekip/goz-kapisi.json": { yeni: "eye-gate.json", wave: 3 },
  "veri/ekip/calisma-kapisi.json": { yeni: "work-gate.json", wave: 3 },
  "veri/ekip/limit-bekleyen.json": { yeni: "limit-pending.json", wave: 3 },
  "veri/ekip/koordinatorler.json": { yeni: "coordinators.json", wave: 3 },
  "veri/ekip/sifirla.json": { yeni: "reset.json", wave: 3 },
  "veri/ekip/yonlendirme.ndjson": { yeni: "routing.ndjson", wave: 3 },
  "veri/ekip/terminal-sunucusu.json": { yeni: "terminal-server.json", wave: 3 },
  "veri/ekip/ayarlar.json": { yeni: "settings.json", wave: 3 },
  "veri/ekip/notlar": { yeni: "notes", wave: 3 },
  "veri/koordinator/sohbet-ozeti.md": { yeni: "chat-summary.md", wave: 3 },
  "veri/koordinator/arsiv": { yeni: "archive", wave: 3 },
  "veri/onbellek/teslim-kucuk": { yeni: "deliverable-thumbs", wave: 3 },
  "veri/onbellek/teslim-ozet": { yeni: "deliverable-summaries", wave: 3 },
  "veri/onbellek/token-kullanimi.json": { yeni: "token-usage.json", wave: 3 },
  "veri/claude-surumleri/durum.json": { yeni: "status.json", wave: 3 },
  "veri/claude-surumleri/terminaller.json": { yeni: "terminals.json", wave: 3 },
  "veri/logs": { yeni: "logs", wave: 3 },
  "veri/logs/coordinator-cikti.log": { yeni: "coordinator-output.log", wave: 3 },
  "veri/logs/guncelleme.log": { yeni: "update.log", wave: 3 },
  "veri/logs/gunluk-tam-test.log": { yeni: "daily-full-test.log", wave: 3 },
  "veri/logs/kararsiz-testler.log": { yeni: "flaky-tests.log", wave: 3 },
  "veri/logs/tam-yeniden-baslat.log": { yeni: "full-restart.log", wave: 3 },
  "veri/logs/terminal-sunucusu.log": { yeni: "terminal-server.log", wave: 3 },
  "veri/logs/terminal-sunucusu.cikti.log": { yeni: "terminal-server.output.log", wave: 3 },
  "veri/logs/terminaller.log": { yeni: "terminals.log", wave: 3 },
  "veri/logs/web-cikti.log": { yeni: "web-output.log", wave: 3 },
  "veri/logs/web-derleme.log": { yeni: "web-build.log", wave: 3 },
  "veri/logs/ekip-oncesi.json": { yeni: "team-before.json", wave: 3 },
  "veri/anthropic-guncellemeler.json": { yeni: "anthropic-updates.json", wave: 3 },
  "veri/anthropic-guncellemeler-istekler.json": {
    yeni: "anthropic-updates-requests.json",
    wave: 3,
  },
  "veri/push-anahtar.json": { yeni: "push-keys.json", wave: 3 },
  "veri/araclar/ENVANTER.md": { yeni: "INVENTORY.md", wave: 3 },
  "veri/araclar/gece-modu": { yeni: "night-mode", wave: 3 },
  "veri/makineler/laptop-kurulum.ps1": { yeni: "laptop-setup.ps1", wave: 3 },
  "veri/referanslar/arayuz": { yeni: "ui", wave: 3 },
  "veri/referanslar/gorsel": { yeni: "visual", wave: 3 },
  "veri/referanslar/ilham": { yeni: "inspiration", wave: 3 },
  "veri/referanslar/oyun": { yeni: "game", wave: 3 },
  "veri/referanslar/ses": { yeni: "audio", wave: 3 },
  "veri/referanslar/.silinen": { yeni: ".deleted", wave: 3 },
  "veri/video-kutuphanesi/inceleme": { yeni: "reviews", wave: 3 },
  "veri/video-kutuphanesi/parcalar": { yeni: "clips", wave: 3 },
  "veri/video-kutuphanesi/stiller": { yeni: "styles", wave: 3 },
  "veri/video-kutuphanesi/tarifler": { yeni: "recipes", wave: 3 },
  "veri/video-kutuphanesi/NASIL.md": { yeni: "HOW.md", wave: 3 },
  "veri/beyin/kurallar/ekip": { yeni: "team", wave: 3 },
  "veri/beyin/kurallar/ekip/calisan.md": { yeni: "worker.md", wave: 3 },
  "veri/beyin/kurallar/ekip/koordinator.md": { yeni: "coordinator.md", wave: 3 },
  "veri/beyin/kurallar/ekip/ortak.md": { yeni: "common.md", wave: 3 },
  "veri/beyin/kurallar/DEGISIKLIK.md": { yeni: "CHANGELOG.md", wave: 3 },
  "veri/beyin/kimlik/profil-gecmis.md": { yeni: "profile-history.md", wave: 3 },
  "veri/beyin/sinav/hatirlama.json": { yeni: "recall.json", wave: 3 },
};

/**
 * Ada göre eşleşen (anahtarı tek tek yazılamayan) adlar: `<rol>.ayarlar.json`, `kotu-<sürüm>.json` gibi.
 * `parent`: üst klasörün eski anahtarı. Ad `oldPrefix` ile başlayıp `oldSuffix` ile bitmeli; sonek varsa
 * arada en az bir karakter kalmalı (`ayarlar.json`, `*.ayarlar.json` ile eşleşmez). Yeni ad aynı ortayı korur.
 * @type {readonly { parent: string, oldPrefix?: string, oldSuffix?: string, newPrefix?: string, newSuffix?: string, wave: number }[]}
 */
export const NAME_PATTERNS = Object.freeze([
  { parent: "veri/ekip", oldSuffix: ".ayarlar.json", newSuffix: ".settings.json", wave: 3 },
  { parent: "veri/ekip", oldSuffix: ".olaylar.ndjson", newSuffix: ".events.ndjson", wave: 3 },
  {
    parent: "veri/claude-surumleri",
    oldPrefix: "kotu-",
    oldSuffix: ".json",
    newPrefix: "bad-",
    newSuffix: ".json",
    wave: 3,
  },
  // site-onizleme.log, site-onizleme-4401.log, ...log.err: yalnız önek değişir
  { parent: "veri/logs", oldPrefix: "site-onizleme", newPrefix: "site-preview", wave: 3 },
]);

/**
 * Ada göre eşleşme: `name`, `parent` altında bir kalıba uyuyorsa yeni adı.
 * @param {string} parent @param {string} name
 * @returns {{ yeni: string, wave: number } | null}
 */
export function patternMatch(parent, name) {
  for (const k of NAME_PATTERNS) {
    if (k.parent !== parent) continue;
    const prefix = k.oldPrefix ?? "";
    const suffix = k.oldSuffix ?? "";
    if (name.length < prefix.length + suffix.length + (suffix ? 1 : 0)) continue;
    if (!name.startsWith(prefix) || !name.endsWith(suffix)) continue;
    const core = name.slice(prefix.length, name.length - suffix.length);
    return { yeni: `${k.newPrefix ?? ""}${core}${k.newSuffix ?? ""}`, wave: k.wave };
  }
  return null;
}

/** Proje hafızası klasörü (yeni ad). */
export const MEMORY_DIR = ".memory";
/** Eski hafıza klasörü: açık dallar yeniden kurulana dek git yollarında ikisi de verilir. */
export const OLD_MEMORY_DIR = ".hafiza";
export const MEMORY_FILES = Object.freeze({
  identity: "identity.md",
  status: "status.md",
  technical: "technical.md",
  decisions: "decisions.md",
  notes: "notes.md",
  chatSummary: "chat-summary.md",
  assets: "assets.md",
});
/** Yeni hafıza dosyası adı → eski ad (`status.md` → `durum.md`). */
export const OLD_MEMORY_FILES = Object.freeze({
  "identity.md": "kimlik.md",
  "status.md": "durum.md",
  "technical.md": "teknik.md",
  "decisions.md": "kararlar.md",
  "notes.md": "notlar.md",
  "chat-summary.md": "sohbet-ozeti.md",
  "assets.md": "varliklar.md",
});

/**
 * Deponun hafıza dosyası (ya da klasörü): `.memory` varsa ya da ikisi de yoksa yeni ad; yalnız eski
 * klasör varsa `.hafiza\<eski dosya adı>`.
 * @param {string} depo
 * @param {string} [dosya] yeni dosya adı (MEMORY_FILES değeri); verilmezse klasör
 * @param {{ var: (p: string) => boolean }} [fs]
 */
export function memoryPath(repo, file, fs = defaultFs) {
  const base = repo.replace(/[\\/]+$/, "");
  const newValue = merge(base, MEMORY_DIR);
  const old = merge(base, OLD_MEMORY_DIR);
  const isOld = !fs.var(newValue) && fs.var(old);
  if (!file) return isOld ? old : newValue;
  return isOld ? merge(old, OLD_MEMORY_FILES[file] ?? file) : merge(newValue, file);
}

/**
 * Git yol belirteçleri: hafıza klasörü ya da dosyasının yeni ve eski göreli yolu.
 * @param {string} [dosya]
 */
export function memoryPathspecs(file) {
  if (!file) return [MEMORY_DIR, OLD_MEMORY_DIR];
  return [`${MEMORY_DIR}/${file}`, `${OLD_MEMORY_DIR}/${OLD_MEMORY_FILES[file] ?? file}`];
}

/** Göreli yol hafıza klasöründe mi (iki ad da). @param {string} goreli */
export function isMemoryPath(relative) {
  const first = String(relative)
    .replace(/^[\\/]+/, "")
    .split(/[\\/]/)[0];
  return first === MEMORY_DIR || first === OLD_MEMORY_DIR;
}

/** Yeni ad → eski ad: kök için düzen işareti. */
const LAYOUT_MARKER = "data";

/** @template T @param {string} ad @returns {T | null} */
function builtin(name) {
  const p = /** @type {{ getBuiltinModule?: (ad: string) => unknown } | undefined} */ (
    globalThis.process
  );
  return typeof p?.getBuiltinModule === "function"
    ? /** @type {T} */ (p.getBuiltinModule(name))
    : null;
}

/** @type {{ var: (p: string) => boolean }} */
const defaultFs = {
  var: (p) => {
    const fs = /** @type {typeof import("node:fs") | null} */ (builtin("node:fs"));
    return fs ? fs.existsSync(p) : false;
  },
};

/** Yol birleştirme: kök hangi ayıracı kullanıyorsa o. @param {string} a @param {string} b */
function merge(a, b) {
  const separator = a.includes("\\") || !a.includes("/") ? "\\" : "/";
  return a.endsWith("\\") || a.endsWith("/") ? `${a}${b}` : `${a}${separator}${b}`;
}

/** Parçaları `\` ya da `/` ile böler, boşları atar. @param {readonly string[]} parcalar */
const splitParts = (parts) => parts.flatMap((p) => String(p).split(/[\\/]+/)).filter(Boolean);

/**
 * Kök taşınmış düzende mi (`<kök>\data` var ve `<kök>\veri` yok ya da `data` ondan yeni değil).
 * Yalnız ikisi de yokken karar için kullanılır.
 * @param {string} kok
 * @param {{ var: (p: string) => boolean }} [fs]
 */
export function isNewLayout(root, fs = defaultFs) {
  return fs.var(merge(root.replace(/[\\/]+$/, ""), LAYOUT_MARKER));
}

/**
 * Eşlemeyle yol çözümü. `bas`: tabanın eski anahtarı ("" kök, "proje:" proje deposu, "veri",
 * "veri/referanslar" …); parçalar bu anahtarın altına eklenerek aranır.
 * @param {string} taban
 * @param {string} bas
 * @param {string[]} parcalar
 * @param {boolean} yeniVarsayilan ikisi de yokken yeni ad mı
 * @param {{ var: (p: string) => boolean }} fs
 */
function resolve(base, start, parts, newDefault, fs) {
  let path = base.replace(/[\\/]+$/, "") || base;
  let key = start;
  for (const p of parts) {
    const parentKey = key;
    key = !key || key.endsWith(":") ? `${key}${p}` : `${key}/${p}`;
    const t = FOLDERS[key] ?? patternMatch(parentKey, p);
    let name = p;
    if (t && !t.ertelendi && t.yeni !== p) {
      const newValue = merge(path, t.yeni);
      if (fs.var(newValue)) name = t.yeni;
      else if (fs.var(merge(path, p))) name = p;
      else if (t.wave === 3) name = dataMigrated(path, key, fs) ? t.yeni : p;
      else name = newDefault ? t.yeni : p;
    }
    path = merge(path, name);
  }
  return path;
}

/** Soğuk açılış veri göçü bitti işareti (scripts/data-migrate.mjs yazar), veri klasörüne göre. */
export const DATA_MIGRATED_MARKER = ["migrations", "data-migrate.done"];
/**
 * 3. dalga adı ikisi de diskte yokken: göç işareti varsa yeni ad, yoksa eski ad. Land ile soğuk açılış
 * arasında eski koordinatör ve terminal sunucusu eski adla çalışıyor; yeni kod da geçici dosyaları
 * (istek, sıfırlama, kanca) eski adla yaratmalı ki iki taraf aynı dosyada buluşsun.
 * @param {string} parent anahtarın son parçasının üst klasörü (diskte çözülmüş)
 * @param {string} key `veri/…` anahtarı
 * @param {{ var: (p: string) => boolean }} fs
 */
function dataMigrated(parent, key, fs) {
  let d = parent;
  for (let i = key.split("/").length - 2; i > 0; i--) d = d.replace(/[\\/]+[^\\/]+[\\/]*$/, "");
  return fs.var(merge(merge(d, DATA_MIGRATED_MARKER[0]), DATA_MIGRATED_MARKER[1]));
}

/**
 * Workspace kökünden eski adlarla verilen yolu diskteki düzene çözer:
 * `yerCoz(kok, "veri", "gecici")` → `<kok>\veri\gecici` ya da `<kok>\data\temp`.
 * Parçalar `\`/`/` içerebilir (`"veri\\beyin\\kurallar"`). Eşlemede olmayan parça aynen kalır.
 * @param {string} kok
 * @param {...string} parcalar
 */
export function placeResolve(root, ...parts) {
  return placeResolveFs(defaultFs, root, ...parts);
}

/**
 * `yerCoz`, dosya sistemi verilerek (test).
 * @param {{ var: (p: string) => boolean }} fs
 * @param {string} kok
 * @param {...string} parcalar
 */
export function placeResolveFs(fs, root, ...parts) {
  return resolve(root, "", splitParts(parts), isNewLayout(root, fs), fs);
}

/**
 * Proje deposu içindeki yol (`teslim` → `deliverables`): yeni ad varsa o, yoksa eski; ikisi de yoksa
 * Workspace kökü (`kok`, yoksa WORKSPACE_ROOT) taşınmışsa yeni ad.
 * @param {string} depo
 * @param {string[] | string} parcalar
 * @param {{ kok?: string, fs?: { var: (p: string) => boolean } }} [o]
 */
export function projectPlaceResolve(repo, parts, o = {}) {
  const fs = o.fs ?? defaultFs;
  const root =
    o.kok ??
    /** @type {{ env?: Record<string, string | undefined> } | undefined} */ (globalThis.process)
      ?.env?.WORKSPACE_ROOT;
  const newValue = root ? isNewLayout(root, fs) : false;
  return resolve(repo, "proje:", splitParts(Array.isArray(parts) ? parts : [parts]), newValue, fs);
}

/** `<kök>\veri` (ya da `<kök>\data`). @param {string} kok */
export const dataFolder = (root) => placeResolve(root, "veri");

/** Klasör adı (son parça). @param {string} p */
const lastPart = (p) =>
  p
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() ?? "";

/**
 * Veri klasörünün (ör. `dirname(DB_PATH)`) içindeki yol, eski adlarla: `veriYerCoz(veri, "ekip")` →
 * `<veri>\ekip` ya da `<veri>\team`. İkisi de yoksa veri klasörünün adı `data` ise yeni ad.
 * @param {string} veri
 * @param {...string} parcalar
 */
export function dataPlaceResolve(data, ...parts) {
  return dataPlaceResolveFs(defaultFs, data, ...parts);
}

/**
 * `veriYerCoz`, dosya sistemi verilerek (test).
 * @param {{ var: (p: string) => boolean }} fs
 * @param {string} veri
 * @param {...string} parcalar
 */
export function dataPlaceResolveFs(fs, data, ...parts) {
  return keyedResolveFs(fs, data, "veri", ...parts);
}

/**
 * Eski anahtarı bilinen bir klasörün içindeki yol: `anahtarliCoz(refKok, "veri/referanslar", "cita")`
 * → `<refKok>\cita` ya da `<refKok>\bars`. İkisi de yoksa taban adı anahtarın yeni adıysa
 * (taşınmış düzen) yeni ad.
 * @param {string} taban
 * @param {string} anahtar KLASORLER anahtarı ("veri", "veri/beyin", "veri/referanslar" …)
 * @param {...string} parcalar
 */
export function keyedResolve(base, key, ...parts) {
  return keyedResolveFs(defaultFs, base, key, ...parts);
}

/**
 * `anahtarliCoz`, dosya sistemi verilerek (test).
 * @param {{ var: (p: string) => boolean }} fs
 * @param {string} taban
 * @param {string} anahtar
 * @param {...string} parcalar
 */
export function keyedResolveFs(fs, base, key, ...parts) {
  const t = FOLDERS[key];
  const newValue = Boolean(t) && lastPart(base).toLowerCase() === t.yeni.toLowerCase();
  return resolve(base, key, splitParts(parts), newValue, fs);
}

/**
 * Kayıtlı mutlak yol (DB, teslim kaydı, kart önizlemesi) taşımadan önce yazılmışsa yeni yerini bulur:
 * yol varsa aynen; yoksa kökten sonraki eski parçalar yeni adlarla denenir. Kök verilmezse ve yol
 * kökün altında değilse aynen döner.
 * @param {string} yol
 * @param {string} kok
 * @param {{ var: (p: string) => boolean }} [fs]
 */
export function registeredPathResolve(path, root, fs = defaultFs) {
  if (!path || fs.var(path)) return path;
  const k = root.replace(/[\\/]+$/, "");
  const norm = (s) => s.replace(/\//g, "\\").toLowerCase();
  if (!norm(path).startsWith(`${norm(k)}\\`)) return path;
  const parts = splitParts([path.slice(k.length)]);
  // Depo içi (projeler\<ad>\teslim\…, sistem\.hafiza\…): kök kısmı ve depo içi kısım ayrı çözülür.
  const repoLength = parts[0] === "projeler" ? 2 : parts[0] === "sistem" ? 1 : 0;
  if (repoLength && parts.length > repoLength) {
    const repo = resolve(k, "", parts.slice(0, repoLength), true, fs);
    const candidate = projectPlaceResolve(repo, parts.slice(repoLength), { kok: k, fs });
    return fs.var(candidate) ? candidate : path;
  }
  const candidate = resolve(k, "", parts, true, fs);
  return fs.var(candidate) ? candidate : path;
}

/**
 * Taşıma listesi için: etkin (ertelenmemiş) eşlemeler, derinden sığa (önce iç klasörler).
 * @returns {{ anahtar: string, eski: string[], yeni: string, proje: boolean, wave: number }[]}
 */
export function movingMappings() {
  return Object.entries(FOLDERS)
    .filter(([key, t]) => !t.ertelendi && t.yeni !== key.split("/").pop())
    .map(([key, t]) => {
      const project = key.startsWith("proje:");
      return {
        anahtar: key,
        eski: (project ? key.slice(6) : key).split("/"),
        yeni: t.yeni,
        proje: project,
        wave: t.wave ?? 0,
      };
    })
    .sort((a, b) => b.eski.length - a.eski.length);
}

/** Ekip durum klasöründeki (`<veri>\team`) dosya: eski adla verilir, diskteki ada çözülür. @param {string} stateDir @param {string} oldName */
export const stateFile = (stateDir, oldName) => keyedResolve(stateDir, "veri/ekip", oldName);

/** Günlük klasöründeki (`<veri>\logs`) dosya: eski adla verilir, diskteki ada çözülür. @param {string} logDir @param {string} oldName */
export const logFile = (logDir, oldName) => keyedResolve(logDir, "veri/logs", oldName);

// ---------------------------------------------------------------------------------------------------
// Çekirdek / kullanıcı katmanı sınırı (Mensyn güncelleme mimarisi, Aşama 1, 2026-12-06).
// Çekirdek: `<kök>\system` (ana depodan gelir). Kullanıcı: `<kök>\extensions` (ekibin eklentileri ve
// ezme dosyaları, ayrı git deposu) ve `<kök>\data` (veri ve ayar). Güncelleme yalnız çekirdeğe yazar.

/** Kullanıcı katmanı klasörü (kök altında). */
export const EXTENSIONS_DIR = "extensions";
/** Hangi eklentinin hangi sırada açık olduğu (`<kök>\extensions\mensyn.lock.json`). */
export const LOCK_FILE = "mensyn.lock.json";
/** Ayar dosyasının (`.env`) veri klasöründeki yeri: `<veri>\config\.env`. */
export const ENV_CONFIG_PARTS = ["config", ".env"];
/** Katman sırası: önce gelen alttadır, sonraki aynı adlı dosyayı ezer. */
export const LAYERS = ["core", "plugin", "overrides", "user"];
/** Eklenti kimliği: klasör adı olarak güvenli. */
const PLUGIN_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

/** Üst klasör (ayıraç korunur). @param {string} p */
function parentOf(p) {
  const t = p.replace(/[\\/]+$/, "");
  const i = Math.max(t.lastIndexOf("\\"), t.lastIndexOf("/"));
  return i > 0 ? t.slice(0, i) : t;
}

/** `<kök>\extensions`. @param {string} root */
export const extensionsFolder = (root) => merge(root.replace(/[\\/]+$/, ""), EXTENSIONS_DIR);

/**
 * Sistem klasörünün (`<kök>\system`) ayar dosyası adayları: yeni yer `<kök>\<veri>\config\.env`, eski
 * yer `<kök>\system\.env`. Kök, sistem klasörünün üstüdür (WORKSPACE_ROOT'a bakılmaz: worktree'deki kod
 * canlı kurulumun .env'ini okumasın; bugün de worktree'de .env yok).
 * @param {string} systemDir
 * @param {{ var: (p: string) => boolean }} [fs]
 * @returns {{ yeni: string, eski: string, veri: string }}
 */
export function envFileCandidates(systemDir, fs = defaultFs) {
  const system = logicalSystemDir(systemDir, fs);
  const data = placeResolveFs(fs, parentOf(system), "veri");
  return {
    yeni: merge(merge(data, ENV_CONFIG_PARTS[0]), ENV_CONFIG_PARTS[1]),
    eski: merge(system, ".env"),
    veri: data,
  };
}

/** Sürüm klasörlerinin üst klasörü: `<kök>\core\<sürüm>` (Mensyn Aşama 3). */
export const CORE_DIR = "core";

/**
 * Sürüm klasöründen (`<kök>\core\v0.5.0`) mantıksal sistem yolu (`<kök>\system`). Node, bağlantı
 * (junction) üzerinden yüklenen modülün yolunu gerçek klasöre çözer (`import.meta.url`, `__dirname`);
 * kök hesabı o yoldan yapılırsa `<kök>\core` çıkar. Üst klasör `core` ve yanında `system` varsa o
 * döner; değilse yol aynen (ana checkout, worktree).
 * @param {string} systemDir
 * @param {{ var: (p: string) => boolean }} [fs]
 */
export function logicalSystemDir(systemDir, fs = defaultFs) {
  const clean = systemDir.replace(/[\\/]+$/, "");
  const parent = parentOf(clean);
  const name = parent.split(/[\\/]/).pop() ?? "";
  if (name.toLowerCase() !== CORE_DIR) return clean;
  const link = merge(parentOf(parent), "system");
  return fs.var(link) ? link : clean;
}

/**
 * Okunacak/yazılacak `.env`: yeni yer varsa o, yoksa eski yer varsa o. İkisi de yoksa veri klasörü
 * varsa yeni yer (yeni kurulum), yoksa eski yer (worktree, yalın checkout: bugünkü davranış).
 * @param {string} systemDir
 * @param {{ var: (p: string) => boolean }} [fs]
 */
export function envFileFor(systemDir, fs = defaultFs) {
  const c = envFileCandidates(systemDir, fs);
  if (fs.var(c.yeni)) return c.yeni;
  if (fs.var(c.eski)) return c.eski;
  return fs.var(c.veri) ? c.yeni : c.eski;
}

/**
 * Kilit dosyasındaki açık eklentiler, sırasıyla. Dosya yoksa ya da bozuksa boş liste.
 * @param {string} root
 * @param {(p: string) => string | null} [read]
 * @returns {string[]}
 */
export function enabledPlugins(root, read = readText) {
  const text = read(merge(extensionsFolder(root), LOCK_FILE));
  if (!text) return [];
  try {
    const lock = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    const list = Array.isArray(lock?.plugins) ? lock.plugins : [];
    return list
      .filter((p) => p && typeof p.id === "string" && PLUGIN_ID.test(p.id) && p.enabled !== false)
      .map((p) => p.id);
  } catch {
    return [];
  }
}

/** @param {string} p @returns {string | null} */
function readText(p) {
  const fs = /** @type {typeof import("node:fs") | null} */ (builtin("node:fs"));
  try {
    return fs && fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
  } catch {
    return null;
  }
}

/**
 * Kural katmanlarının kökleri, alttan üste. Her kök `team\` (`ekip\`), `playbooks\` (`is-turleri\`) ve
 * `skills\` alt klasörlerini taşıyabilir: çekirdek `system\packages\prompts`, açık eklentiler
 * `extensions\plugins\<id>`, `extensions\overrides`, kullanıcı `<veri>\knowledge\rules`.
 * @param {string} root
 * @param {{ systemDir?: string, fs?: { var: (p: string) => boolean }, read?: (p: string) => string | null }} [o]
 * @returns {{ layer: string, id?: string, dir: string }[]}
 */
export function ruleLayers(root, o = {}) {
  const fs = o.fs ?? defaultFs;
  const k = root.replace(/[\\/]+$/, "");
  const system = o.systemDir ?? placeResolveFs(fs, k, "sistem");
  const ext = extensionsFolder(k);
  return [
    { layer: "core", dir: merge(merge(system, "packages"), "prompts") },
    ...enabledPlugins(k, o.read).map((id) => ({
      layer: "plugin",
      id,
      dir: merge(merge(ext, "plugins"), id),
    })),
    { layer: "overrides", dir: merge(ext, "overrides") },
    {
      layer: "user",
      dir: dataPlaceResolveFs(fs, placeResolveFs(fs, k, "veri"), "beyin", "kurallar"),
    },
  ];
}

/**
 * Kural dosyasının geçerli kopyası: en üst katmandaki var olan dosya. `alt`: "ekip" | "is-turleri" |
 * "skills" (eski anahtarlar; diskte hangi ad varsa). Hiçbir katmanda yoksa null.
 * @param {string} root
 * @param {string} sub
 * @param {string} file
 * @param {{ systemDir?: string, fs?: { var: (p: string) => boolean }, read?: (p: string) => string | null }} [o]
 * @returns {{ path: string, layer: string, id?: string } | null}
 */
export function layeredRuleFile(root, sub, file, o = {}) {
  const fs = o.fs ?? defaultFs;
  const layers = ruleLayers(root, o);
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    const path = keyedResolveFs(fs, l.dir, "veri/beyin/kurallar", sub, file);
    if (fs.var(path)) return { path, layer: l.layer, ...(l.id ? { id: l.id } : {}) };
  }
  return null;
}
