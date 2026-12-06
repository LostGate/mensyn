// Karşılamadaki "programlar" adımının kataloğu (istemci ve sunucu ortak, saf): hangi seçim hangi
// programı ister, winget kimliği ne. Algılama ve kurma sunucuda (programs-server.ts).
// Liste README "Optional tools" tablosunu temel alır.

export const PROGRAM_IDS = ["python", "ffmpeg", "blender", "kicad", "edge", "tailscale"] as const;
export type ProgramId = (typeof PROGRAM_IDS)[number];

export interface ProgramInfo {
  id: ProgramId;
  name: string;
  /** winget paket kimliği; yoksa Windows ile gelir, kurulmaz. */
  winget: string | null;
  /** Hangi seçimler bu programı ister (amaç kimlikleri). */
  goals: readonly string[];
}

export const PROGRAMS: readonly ProgramInfo[] = [
  {
    id: "python",
    name: "Python 3",
    winget: "Python.Python.3.13",
    goals: ["software", "hardware", "research", "writing", "business"],
  },
  { id: "ffmpeg", name: "FFmpeg", winget: "Gyan.FFmpeg", goals: ["video"] },
  {
    id: "blender",
    name: "Blender",
    winget: "BlenderFoundation.Blender",
    goals: ["hardware", "design", "video"],
  },
  { id: "kicad", name: "KiCad", winget: "KiCad.KiCad", goals: ["hardware"] },
  {
    id: "edge",
    name: "Microsoft Edge",
    winget: null,
    goals: ["research", "writing", "business", "learning"],
  },
  { id: "tailscale", name: "Tailscale", winget: "Tailscale.Tailscale", goals: [] },
];

export function isProgramId(v: unknown): v is ProgramId {
  return typeof v === "string" && (PROGRAM_IDS as readonly string[]).includes(v);
}

export function programInfo(id: ProgramId): ProgramInfo {
  return PROGRAMS.find((p) => p.id === id)!;
}

/**
 * Seçilen amaçların istediği programlar (katalog sırasıyla). Tailscale hep sonda, isteğe bağlı:
 * Workspace'i diğer cihazlardan açmak her amaçta işe yarar.
 */
export function programsForGoals(goals: readonly string[]): { id: ProgramId; optional: boolean }[] {
  const needed = PROGRAMS.filter((p) => p.goals.some((g) => goals.includes(g))).map((p) => ({
    id: p.id,
    optional: false,
  }));
  return [...needed, { id: "tailscale", optional: true }];
}

export type DetectState = "installed" | "missing" | "unknown";

export interface ProgramStatus {
  id: ProgramId;
  state: DetectState;
  version: string | null;
}

export type InstallState = "running" | "done" | "error";

export interface InstallJob {
  id: ProgramId;
  state: InstallState;
  /** 0–100; bilinmiyorsa null. */
  percent: number | null;
  /** Son anlamlı satır (indiriliyor, kuruluyor, hata metni). */
  message: string;
  /** Kuru çalıştırma: gerçek kurulum yapılmadı. */
  dryRun: boolean;
  status?: ProgramStatus;
}
