// Video kütüphanesi seçimi (2026-11-16): `veri\video-kutuphanesi\INDEX.md` satırlarından iş tarifine
// uygun tarif, motor, stil, bileşen, araç ve zorunlu kontrolleri seçer. Satır biçimi ve puanlama
// `referans bul` ile aynıdır (`indeksAyristir`, `puanla`); yalnız INDEX yolu ve gruplama farklı.
// Alanlar: tarif · motor · stil · bilesen · kontrol · inceleme · arac.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { keyedResolve } from "@workspace/shared/yerlesim";
import { type IndexLine, parseIndex, puanla, sadele } from "../reference-find";

export interface LibraryLine extends IndexLine {
  puan: number;
  zorunlu: boolean;
}

export interface VideoSelection {
  tarif: LibraryLine | null;
  motorlar: LibraryLine[];
  stiller: LibraryLine[];
  bilesenler: LibraryLine[];
  araclar: LibraryLine[];
  zorunlu: LibraryLine[];
  /** `video kontrol` için tür adı (tarifin konusu; tarif yoksa "genel"). */
  tur: string;
}

export interface SelectionOption {
  /** Son videolarda kullanılan, bu sefer önerilmeyecek stil konuları. */
  excluded?: string[];
  styleCount?: number;
  componentCount?: number;
}

export function readLibrary(root: string): IndexLine[] {
  const path = join(root, "INDEX.md");
  return existsSync(path) ? parseIndex(readFileSync(path, "utf8")) : [];
}

function sort(lines: LibraryLine[], threshold: number): LibraryLine[] {
  return lines
    .filter((s) => s.puan >= threshold)
    .sort((a, b) => b.puan - a.puan || a.konu.localeCompare(b.konu));
}

export function videoSec(
  lines: IndexLine[],
  query: string,
  {
    excluded: haric = [],
    styleCount: stilSayisi = 3,
    componentCount: bilesenSayisi = 6,
  }: SelectionOption = {},
): VideoSelection {
  const scored: LibraryLine[] = lines.map((s) => ({
    ...s,
    puan: puanla(s, query),
    zorunlu: s.etiketler.some((e) => sadele(e) === "zorunlu"),
  }));
  const group = (field: string) => scored.filter((s) => s.alan === field);
  const excludedSet = new Set(haric.map(sadele));

  const recipe = sort(group("tarif"), 2)[0] ?? null;
  // Tarif bulunduysa onun etiketleri de sorguya eklenir: "reel" diyen iş tarifin proje
  // etiketiyle o projenin bileşenlerini de bulur.
  const wideQuery = recipe ? `${query} ${recipe.konu} ${recipe.etiketler.join(" ")}` : query;
  const again = (field: string) => group(field).map((s) => ({ ...s, puan: puanla(s, wideQuery) }));

  const styles = sort(again("stil"), 3)
    .filter((s) => !excludedSet.has(sadele(s.konu)))
    .slice(0, stilSayisi);
  return {
    tarif: recipe,
    motorlar: sort(again("motor"), 3).slice(0, 2),
    stiller: styles,
    bilesenler: sort(again("bilesen"), 3).slice(0, bilesenSayisi),
    araclar: sort(again("arac"), 4).slice(0, 3),
    zorunlu: scored.filter((s) => s.zorunlu),
    tur: recipe?.konu ?? "genel",
  };
}

function line(s: LibraryLine, root: string, folder?: string): string {
  const path = folder
    ? `\n     ${keyedResolve(root, "veri/video-kutuphanesi", folder, `${s.konu}.md`)}`
    : "";
  return `   - ${s.konu} — ${s.ne}${path}`;
}

export function selectionText(selection: VideoSelection, root: string): string {
  const part: string[] = [];
  part.push(
    selection.tarif
      ? `Recipe: ${selection.tarif.konu} — ${selection.tarif.ne}\n   ${keyedResolve(root, "veri/video-kutuphanesi", "tarifler", `${selection.tarif.konu}.md`)}`
      : "Recipe: no suitable recipe (general rules: playbooks\\video.md)",
  );
  const block = (title: string, list: LibraryLine[], empty: string, folder?: string) =>
    part.push(
      `${title}:\n${list.length ? list.map((s) => line(s, root, folder)).join("\n") : `   ${empty}`}`,
    );
  block("Engine", selection.motorlar, "the engine in the recipe");
  block(
    "Style candidates (consider 2–3 directions, pick one and give the reason)",
    selection.stiller,
    "no suitable style",
    "stiller",
  );
  block(
    "Components",
    selection.bilesenler,
    "no suitable component; if you write one, add it to the library",
  );
  block("Tools", selection.araclar, "no extra tools");
  block("Required checks", selection.zorunlu, "not defined");
  part.push(`After render: video kontrol <mp4> --tur ${selection.tur}`);
  return part.join("\n");
}
