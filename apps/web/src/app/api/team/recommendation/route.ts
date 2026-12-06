// Makineye göre önerilen çalışan sayısı (Ayarlar › Ekip): RAM, çekirdek ve şu anki yük okunur, hesap
// `recommendWorkerCount` (ölçülmüş ajan payları, @workspace/shared team-recommendation).
import { cpus, freemem, totalmem } from "node:os";
import { NextResponse } from "next/server";
import { recommendWorkerCount } from "@workspace/shared";
import { freshTeam } from "@/lib/team-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const GB = 1024 ** 3;
const LOAD_SAMPLE_MS = 250;

function cpuTimes(): { idle: number; total: number } {
  let idle = 0;
  let total = 0;
  for (const c of cpus()) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle;
  }
  return { idle, total };
}

/** Kısa pencerede işlemci yükü (%); ölçülemezse null. */
async function cpuLoad(): Promise<number | null> {
  const a = cpuTimes();
  await new Promise((r) => setTimeout(r, LOAD_SAMPLE_MS));
  const b = cpuTimes();
  const total = b.total - a.total;
  return total > 0 ? Math.round((1 - (b.idle - a.idle) / total) * 100) : null;
}

export async function GET() {
  const machine = {
    totalRamGb: totalmem() / GB,
    freeRamGb: freemem() / GB,
    logicalCores: cpus().length,
    currentCount: freshTeam().calisanSayisi,
  };
  return NextResponse.json(
    { machine: { ...machine, cpuLoad: await cpuLoad() }, ...recommendWorkerCount(machine) },
    { headers: { "cache-control": "no-store" } },
  );
}
