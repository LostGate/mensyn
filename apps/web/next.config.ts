import { dataPlaceResolve, envFileFor, placeResolve } from "@workspace/shared/yerlesim";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseEnv } from "node:util";
import type { NextConfig } from "next";
import { LEGACY_API_PATHS } from "./src/lib/legacy-api-paths";

const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/** .env'yi BOM'a dayanıklı yükler (Not Defteri/PowerShell 5.1 BOM ekler); var olanı ezmez. */
function loadEnvTolerant(path: string): void {
  const text = stripBom(readFileSync(path, "utf8"));
  for (const [key, value] of Object.entries(parseEnv(text))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

// Kök .env tek kaynaktır; Next yalnızca kendi klasörüne baktığı için elle yüklenir.
const repoRoot = resolve(__dirname, "../..");
const rootEnv = envFileFor(repoRoot);
if (existsSync(rootEnv)) {
  loadEnvTolerant(rootEnv);
}

/**
 * Kurulum ayarı (`<veri>\kurulum.json`: ad, unvan, ekip adları) derlemede gömülür: istemci ve sunucu
 * çizimi aynı değeri görür (hidrasyon farkı, ad titremesi yok). Doğrulama `aktifKurulum`'da (yerel
 * uygulama: yollar da gömülür, arayüz metinleri kökü gösterir; sır alanı yok). Dosya değişirse arayüz yeniden başlayınca görür (`/api/kurulum` hemen).
 */
function kurulumMetni(): string {
  const setupData = process.env.SETUP_DATA ?? process.env.KURULUM_VERI;
  const veri = setupData
    ? resolve(setupData)
    : process.env.WORKSPACE_ROOT
      ? placeResolve(resolve(process.env.WORKSPACE_ROOT), "veri")
      : process.env.DB_PATH
        ? dirname(resolve(process.env.DB_PATH))
        : null;
  const yol = veri ? dataPlaceResolve(veri, "kurulum.json") : null;
  if (!yol || !existsSync(yol)) return "{}";
  try {
    const ham = JSON.parse(stripBom(readFileSync(yol, "utf8"))) as unknown;
    return JSON.stringify(ham);
  } catch {
    return "{}";
  }
}

const setupText = kurulumMetni();

// 3B ajan modeli isteğe bağlı: açık kaynak paketinde yok (Claude simgesinden türetilmiş). Yoksa arayüz
// dosyaları hiç istemeden 2B yüzü çizer.
const face3d = existsSync(resolve(__dirname, "public", "yuz3b", "claude-bot.glb")) ? "1" : "0";

// Kenar çubuğundaki dış uygulamalar sahibin kurulumuna özel (external-apps.json); açık kaynak paketinde
// dosya yok, liste boş kalır (lib/external-app.ts).
function externalAppsText(): string {
  const path = resolve(__dirname, "external-apps.json");
  if (!existsSync(path)) return "[]";
  try {
    return JSON.stringify(JSON.parse(stripBom(readFileSync(path, "utf8"))));
  } catch {
    return "[]";
  }
}

const nextConfig: NextConfig = {
  // Canlı güncelleme yeni sürümü eski sürüm çalışırken ayrı klasöre derler (scripts/live-update.ps1).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  devIndicators: false,
  // Eski adı da gömülür: canlı güncellemede eski kod hâlâ onu okuyabilir.
  env: {
    WORKSPACE_SETUP: setupText,
    WORKSPACE_KURULUM: setupText,
    WORKSPACE_FACE_3D: face3d,
    WORKSPACE_EXTERNAL_APPS: externalAppsText(),
  },
  transpilePackages: ["@workspace/db", "@workspace/shared"],
  // Yerel ikili taşıyan paketler (küçük resim üretimi) paketlenmez, Node’dan yüklenir.
  serverExternalPackages: ["better-sqlite3", "sharp", "@napi-rs/canvas", "pdfjs-dist"],
  experimental: {
    // proxy.ts varken istek gövdesi varsayılan 10 MB'ta kesilir; sohbet eki sınırı (50 MB) ile eşitlenir.
    proxyClientMaxBodySize: "50mb",
  },
  // Eski (Türkçe) API yolları yeni adlara içeride yönlendirilir (koordinatör, kabuk, betikler, açık sekmeler).
  async rewrites() {
    return {
      beforeFiles: LEGACY_API_PATHS.map(([source, destination]) => ({ source, destination })),
      afterFiles: [],
      fallback: [],
    };
  },
  turbopack: {
    root: repoRoot,
  },
};

export default nextConfig;
