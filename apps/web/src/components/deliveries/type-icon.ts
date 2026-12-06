// Teslim dosyası türüne göre ikon, etiket ve renk. Önizlemesi çıkmayan türlerde (Office, arşiv,
// program, 3B) küçük resmin yerini tutar; ikonlar tek aile (lucide), tek çizgi kalınlığı.
import {
  AppWindow,
  File,
  FileArchive,
  FileAxis3d,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideoCamera,
  Presentation,
} from "lucide-react";
import { deliveryExtraText } from "@/lib/strings-extra";

export interface TypeIcon {
  Icon: typeof File;
  label: string;
  color: string;
}

type TypeRecord = { Icon: typeof File; tur: keyof typeof deliveryExtraText.tur; color: string };

const TYPES: [RegExp, TypeRecord][] = [
  [/\.pdf$/i, { Icon: FileText, tur: "pdf", color: "text-status-error" }],
  [
    /\.(png|jpe?g|gif|webp|svg)$/i,
    { Icon: FileImage, tur: "gorsel", color: "text-accent-purple" },
  ],
  [/\.(mp4|webm|mov|m4v)$/i, { Icon: FileVideoCamera, tur: "video", color: "text-accent-pink" }],
  [/\.pptx?$/i, { Icon: Presentation, tur: "sunum", color: "text-accent-amber" }],
  [/\.(xlsx?|csv|tsv)$/i, { Icon: FileSpreadsheet, tur: "tablo", color: "text-accent-green" }],
  [/\.docx?$/i, { Icon: FileText, tur: "belge", color: "text-accent-blue" }],
  [/\.(md|txt|log)$/i, { Icon: FileText, tur: "metin", color: "text-muted-foreground" }],
  [
    /\.(stl|step|stp|3mf|obj|glb|f3d|sldprt|sldasm|kicad_\w+)$/i,
    { Icon: FileAxis3d, tur: "cad", color: "text-accent-blue" },
  ],
  [/\.(zip|7z|rar|tar|gz)$/i, { Icon: FileArchive, tur: "arsiv", color: "text-accent-amber" }],
  [
    /\.(exe|msi|appx|msix)$/i,
    { Icon: AppWindow, tur: "program", color: "text-muted-foreground" },
  ],
  [
    /\.(ts|tsx|js|jsx|mjs|cjs|json|py|c|h|cpp|hpp|ino|ps1|sh|ya?ml|toml|ini|css|html?|xml|sql|rs|go)$/i,
    { Icon: FileCode, tur: "kod", color: "text-muted-foreground" },
  ],
];

const OTHER: TypeRecord = { Icon: File, tur: "dosya", color: "text-muted-foreground" };

export function typeIcon(name: string): TypeIcon {
  const { Icon, tur: type, color } = TYPES.find(([re]) => re.test(name))?.[1] ?? OTHER;
  return { Icon, color, label: deliveryExtraText.tur[type] };
}

export function extension(name: string): string {
  return name.includes(".") ? name.split(".").pop()!.toUpperCase() : "";
}
