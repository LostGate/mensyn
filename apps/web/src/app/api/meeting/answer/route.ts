// Toplantı sayfasından cevap: bekleyen izin/soru ilgili oturuma gider (lib/toplanti-cevap.ts).
// Çalışan isteğinde bekleyen hâlâ aynı mı (aynı tür ve başlangıç anı) ekip etkinliğinden doğrulanır;
// değilse 409 (kullanıcı terminalden cevaplamış ya da istem kalkmış).
import { NextResponse } from "next/server";
import { z } from "zod";
import { getTeamActivity } from "@workspace/db";
import { getDb } from "@/lib/db";
import { originAllowed } from "@/lib/sharing";
import {
  surveyKeys,
  screenSurveyKeys,
  permissionKeys,
  textKeys,
  forwardToChat,
  writeTerminal,
  type Key,
} from "@/lib/meeting-answer";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const role = z.string().regex(/^calisan\d$/);
const time = z.string().min(1).max(40);
const project = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,60}$/)
  .nullable();

const schema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("izin"),
    role,
    time,
    choice: z.union([z.number().int().min(1).max(9), z.literal("ret")]),
  }),
  z.object({
    kind: z.literal("anket"),
    role,
    time,
    answers: z
      .array(
        z.object({
          selected: z.array(z.number().int()).max(9),
          other: z.string().max(2000).optional(),
        }),
      )
      .min(1)
      .max(4)
      .nullable(),
  }),
  z.object({
    kind: z.literal("ekran-anket"),
    role,
    time,
    /** Ekrandaki soru metni (null: gözden geçirme); başka soruya geçilmişse 409. */
    question: z.string().max(4000).nullable(),
    answer: z.discriminatedUnion("action", [
      z.object({
        action: z.literal("sec"),
        choice: z.array(z.number().int().min(1).max(9)).max(9),
        other: z.string().max(2000).optional(),
      }),
      z.object({ action: z.literal("gonder") }),
      z.object({ action: z.literal("atla") }),
    ]),
  }),
  z.object({ kind: z.literal("soru"), role, time, text: z.string().trim().min(1).max(4000) }),
  z.object({
    kind: z.literal("koordinator-anket"),
    project,
    itemId: z.string().min(1).max(80),
    answers: z.record(z.string(), z.string().max(2000)).nullable(),
  }),
  z.object({
    kind: z.literal("koordinator-izin"),
    project,
    permissionId: z.string().min(1).max(80),
    allow: z.boolean(),
  }),
]);

const port = () => Number(process.env.WEB_PORT ?? 4100);

export async function POST(request: Request) {
  if (!originAllowed(request.headers.get("origin"), request.headers.get("host")))
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const c = parsed.data;
  try {
    if (c.kind === "koordinator-anket") {
      await forwardToChat(c.project, { t: "soru_cevap", id: c.itemId, answers: c.answers }, port());
      return NextResponse.json({ ok: true });
    }
    if (c.kind === "koordinator-izin") {
      await forwardToChat(
        c.project,
        { t: "izin_cevap", id: c.permissionId, permission: c.allow },
        port(),
      );
      return NextResponse.json({ ok: true });
    }
    const e = getTeamActivity(getDb())?.members[c.role]?.action;
    const expected = c.kind === "izin" ? "onay" : "cevap";
    const same =
      e?.kind === expected &&
      e.time === c.time &&
      (c.kind !== "anket" || e.pending?.kind === "anket") &&
      (c.kind !== "ekran-anket" ||
        (e.pending?.kind === "ekran-anket" && (e.pending.question?.text ?? null) === c.question));
    if (!same) return NextResponse.json({ error: apiError.requestNotWaiting }, { status: 409 });
    let keys: Key[];
    if (c.kind === "izin") {
      const prompt = e.pending?.kind === "izin" ? e.pending : null;
      const options = prompt?.options ?? [];
      if (c.choice !== "ret" && options.length && !options.some((s) => s.no === c.choice))
        return NextResponse.json({ error: apiError.invalidOption }, { status: 400 });
      keys = permissionKeys(c.choice, prompt?.variant);
    } else if (c.kind === "anket") {
      const questions = e.pending?.kind === "anket" ? e.pending.questions : [];
      try {
        keys = surveyKeys(questions, c.answers);
      } catch (err) {
        return NextResponse.json({ error: (err as Error).message }, { status: 400 });
      }
    } else if (c.kind === "ekran-anket") {
      if (e.pending?.kind !== "ekran-anket")
        return NextResponse.json({ error: apiError.requestNotWaiting }, { status: 409 });
      try {
        keys = screenSurveyKeys(e.pending, c.answer);
      } catch (err) {
        return NextResponse.json({ error: (err as Error).message }, { status: 400 });
      }
    } else keys = textKeys(c.text);
    await writeTerminal(c.role, keys, port());
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : apiError.gonderilemedi },
      { status: 502 },
    );
  }
}
