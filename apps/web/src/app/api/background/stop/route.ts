// "Arkada ne var" Durdur (arayüz önce onay ister): { key: "n:<pid>" } nazik işini (sırada olmalı),
// { key: "k:<rol>:<id>" } çalışanın arka plan komutunu kapatır. İkisi de yalnız o işin süreç
// ağacını kapatır; başka sürece dokunmaz.
import { NextResponse } from "next/server";
import { stop } from "@workspace/nazik/stop.mjs";
import { panelData } from "@workspace/nazik/panel.mjs";
import { closeTree, claudeProcesses, findCommandProcess } from "@/lib/background-process";
import { findCommand } from "@/lib/background-server";
import { sameOrigin } from "@/lib/origin";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return reply({ error: "izin yok" }, 403);
  let key = "";
  try {
    key = String((await request.json())?.key ?? "");
  } catch {
    return reply({ error: apiError.invalidJson }, 400);
  }
  const n = /^n:(\d+)$/.exec(key);
  if (n) {
    const pid = Number(n[1]);
    const v = panelData();
    if (![...v.calisan, ...v.sirada, ...v.birakilan].some((g) => g.pid === pid))
      return reply({ error: apiError.taskNotQueued }, 404);
    try {
      return reply({ ok: true, ...(await stop(pid)) });
    } catch (e) {
      return reply({ error: (e as Error).message }, 500);
    }
  }
  const k = /^k:([\w-]{1,64}):([\w-]{1,64})$/.exec(key);
  if (k) {
    const command = findCommand(k[1]!, k[2]!);
    if (!command) return reply({ error: apiError.commandNotRunning }, 404);
    const s = findCommandProcess(
      await claudeProcesses(),
      command.rol,
      command.komut,
      Date.parse(command.zaman),
    );
    if (!s) return reply({ error: apiError.noCommandProcess }, 404);
    const error = await closeTree(s.pid);
    return error ? reply({ error }, 500) : reply({ ok: true, pid: s.pid });
  }
  return reply({ error: apiError.unknownTask }, 400);
}
