// Proje hafızası (.memory/) okuma. Ajanlara tamamı değil görevle ilgili bölümler verilir (PLAN bölüm 4).
import { existsSync, readFileSync } from "node:fs";
import { memoryPath } from "@workspace/shared/yerlesim";

export const MEMORY_FILES = [
  "identity",
  "technical",
  "decisions",
  "status",
  "assets",
  "notes",
] as const;
export type MemoryFile = (typeof MEMORY_FILES)[number];

const DEFAULT_LIMIT = 6000;

export function readMemoryFile(
  repoPath: string,
  file: MemoryFile,
  limit = DEFAULT_LIMIT,
): string | null {
  const path = memoryPath(repoPath, `${file}.md`);
  if (!existsSync(path)) return null;
  const text = readFileSync(path, "utf8").trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n\n… (truncated, ${text.length - limit} more characters)`;
}

/** Netleştirme/planlama için: kimlik + durum + kararların son kısmı. */
export function memoryForClarification(repoPath: string): string {
  const parts: string[] = [];
  const identity = readMemoryFile(repoPath, "identity");
  if (identity) parts.push(`#### identity.md\n${identity}`);
  const status = readMemoryFile(repoPath, "status");
  if (status) parts.push(`#### status.md\n${status}`);
  const decisions = readMemoryFile(repoPath, "decisions", 100_000);
  if (decisions) {
    const lines = decisions.split("\n").filter((l) => l.startsWith("- "));
    const tail = lines.slice(-12).join("\n");
    if (tail) parts.push(`#### decisions.md (son kararlar)\n${tail}`);
  }
  return parts.length ? parts.join("\n\n") : "(memory is empty)";
}

/** Planlama için ek olarak technical.md ve assets.md. */
export function memoryForPlanning(repoPath: string): string {
  const parts = [memoryForClarification(repoPath)];
  const technical = readMemoryFile(repoPath, "technical");
  if (technical) parts.push(`#### technical.md\n${technical}`);
  const assets = readMemoryFile(repoPath, "assets", 3000);
  if (assets) parts.push(`#### assets.md\n${assets}`);
  return parts.join("\n\n");
}
