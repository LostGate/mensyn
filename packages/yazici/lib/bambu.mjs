// Bambu Lab yazıcısı (P1S) yerel ağ: ayarlar, durum özeti, baskı komutu ve Bambu Studio dilimleme.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import tls from "node:tls";
import { workspaceRoot } from "../../nazik/root.mjs";
import { envFileFor, placeResolve } from "../../shared/src/yerlesim.mjs";

/** .env'den okunacak adlar. Erişim kodu hiçbir çıktıya ya da hata iletisine yazılmaz. */
export const SETTING_NAMES = {
  ip: "BAMBU_IP",
  series: "BAMBU_SERIAL",
  kod: "BAMBU_ACCESS_CODE",
  studio: "BAMBU_STUDIO",
};

/** Basit .env ayrıştırıcı (BOM, yorum ve tırnak toleranslı). */
export function resolveEnv(text) {
  const out = {};
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m) continue;
    let v = m[2];
    if (/^(["']).*\1$/.test(v.trim())) v = v.trim().slice(1, -1);
    else v = v.replace(/\s+#.*$/, "").trim();
    out[m[1]] = v;
  }
  return out;
}

/** Ayarlar: önce süreç ortamı, yoksa Workspace ana checkout'unun .env'i. */
export function settings(env = process.env) {
  const root = workspaceRoot(env);
  const file = envFileFor(placeResolve(root, "sistem"));
  const fromFile = existsSync(file) ? resolveEnv(readFileSync(file, "utf8")) : {};
  const get = (name) => env[name] || fromFile[name] || "";
  return {
    ip: get(SETTING_NAMES.ip),
    series: get(SETTING_NAMES.series),
    kod: get(SETTING_NAMES.kod),
    studio: get(SETTING_NAMES.studio) || "C:\\Program Files\\Bambu Studio\\bambu-studio.exe",
    envFile: file,
  };
}

export function missingSettings(a) {
  return [
    !a.ip && SETTING_NAMES.ip,
    !a.series && SETTING_NAMES.series,
    !a.kod && SETTING_NAMES.kod,
  ].filter(Boolean);
}

/**
 * Yazıcıya TLS bağlantısı. Yazıcının sertifikası kendinden imzalıdır (CN = seri no); zincir doğrulanamaz,
 * bu yüzden kimlik CN ile kontrol edilir.
 */
export function tlsConnect(series) {
  return (host, port, { session } = {}) =>
    new Promise((resolve, reject) => {
      const s = tls.connect({
        host,
        port,
        rejectUnauthorized: false,
        session: session,
        timeout: 10_000,
      });
      s.once("secureConnect", () => {
        const cn = s.getPeerCertificate()?.subject?.CN;
        if (series && cn && cn !== series) {
          s.destroy();
          reject(new Error(`Yazıcı sertifikası beklenen seri numarasıyla eşleşmiyor (${cn})`));
          return;
        }
        resolve(s);
      });
      s.once("timeout", () => {
        s.destroy();
        reject(new Error(`${host}:${port} yanıt vermedi (yazıcı açık ve aynı ağda mı?)`));
      });
      s.once("error", reject);
    });
}

export const topics = (series) => ({
  report: `device/${series}/report`,
  request: `device/${series}/request`,
});

export const PUSHALL = JSON.stringify({
  pushing: { sequence_id: "0", command: "pushall", version: 1, push_target: 1 },
});

const STATES = {
  IDLE: "boşta",
  PREPARE: "hazırlanıyor",
  RUNNING: "basıyor",
  PAUSE: "duraklatıldı",
  FINISH: "bitti",
  FAILED: "başarısız",
  SLICING: "dilimleniyor",
};

/** Yazıcı raporundan (print alanı) okunur özet. P1 serisi yalnız değişenleri gönderir; birleştirilerek tutulur. */
export function statusSummary(p) {
  const ams = (p.ams?.ams ?? []).flatMap((u, ui) =>
    (u.tray ?? [])
      .filter((t) => t.tray_type)
      .map((t) => ({
        yuva: ui * 4 + Number(t.id),
        tur: t.tray_type,
        renk: t.tray_color ? `#${String(t.tray_color).slice(0, 6)}` : null,
        ad: t.tray_sub_brands || null,
      })),
  );
  return {
    durum: p.gcode_state ?? null,
    durumTr: STATES[p.gcode_state] ?? p.gcode_state ?? "bilinmiyor",
    dosya: p.gcode_file || null,
    is: p.subtask_name || null,
    yuzde: p.mc_percent ?? null,
    kalanDk: p.mc_remaining_time ?? null,
    katman: p.layer_num != null ? `${p.layer_num}/${p.total_layer_num ?? "?"}` : null,
    nozul: p.nozzle_temper != null ? Math.round(p.nozzle_temper) : null,
    tabla: p.bed_temper != null ? Math.round(p.bed_temper) : null,
    ams,
    hms: (p.hms ?? []).length,
  };
}

/** Birleşik rapor: iç içe nesneler derin birleştirilir, diziler değiştirilir. */
export function merge(target, source) {
  for (const [k, v] of Object.entries(source)) {
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      target[k] &&
      typeof target[k] === "object"
    )
      merge(target[k], v);
    else target[k] = v;
  }
  return target;
}

/** Güvenli SD kart dosya adı: yalnız harf, rakam, tire, alt çizgi, nokta. */
export function sdName(name) {
  const clean = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^A-Za-z0-9._-]+/g, "_");
  return clean.endsWith(".3mf") ? clean : `${clean}.3mf`;
}

/**
 * project_file baskı komutu (P1 serisi). ams: yuva listesi (3mf'deki her filament için bir AMS yuvası)
 * ya da null (harici makara).
 */
export function printCommand({ dosya: file, plate = 1, ams, bedLevel = true, timelapse = false }) {
  return JSON.stringify({
    print: {
      sequence_id: "0",
      command: "project_file",
      param: `Metadata/plate_${plate}.gcode`,
      url: `ftp:///${file}`,
      subtask_name: file.replace(/\.gcode\.3mf$|\.3mf$/, ""),
      project_id: "0",
      profile_id: "0",
      task_id: "0",
      subtask_id: "0",
      md5: "",
      bed_type: "auto",
      bed_leveling: bedLevel,
      flow_cali: false,
      vibration_cali: false,
      layer_inspect: false,
      timelapse: timelapse,
      use_ams: ams !== null,
      ams_mapping: ams ?? [],
    },
  });
}

/** Bambu Studio komut satırı dilimleme argümanları. */
export function sliceArguments({
  model,
  output,
  makine: machine,
  processProfile,
  filaments = [],
  plate = 0,
}) {
  const args = ["--slice", String(plate)];
  const setting = [machine, processProfile].filter(Boolean);
  if (setting.length) args.push("--load-settings", setting.join(";"));
  if (filaments.length) args.push("--load-filaments", filaments.join(";"));
  args.push("--outputdir", dirname(output), "--export-3mf", basename(output), model);
  return args;
}
