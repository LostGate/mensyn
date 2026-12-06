// Paylaşım hedefi: PWA share_target (Android) ve iOS Kestirmeler ("Jarvis'e gönder") buraya POST eder.
// multipart (title, text, url, files) ya da JSON ({ metin, url, baslik }) kabul edilir; içerik koordinatör
// sohbetine mesaj ve ek olarak düşer. Erişim kapısı proxy.ts'te (yalnızca izinli Tailscale hesabı).
import { NextResponse } from "next/server";
import type { ChatAttachment } from "@workspace/shared";
import { originAllowed, sharingText, sendToChat } from "@/lib/sharing";
import { LoadingError, saveAttachment } from "@/lib/upload";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const text = (v: FormDataEntryValue | null | undefined) => (typeof v === "string" ? v : null);

export async function POST(request: Request) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!originAllowed(request.headers.get("origin"), host)) {
    return NextResponse.json({ error: apiError.otherOriginSharing }, { status: 403 });
  }
  const type = request.headers.get("content-type") ?? "";
  let fields: { baslik: string | null; metin: string | null; url: string | null };
  const files: File[] = [];
  if (type.includes("application/json")) {
    const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const s = (k: string) => (typeof b?.[k] === "string" ? (b[k] as string) : null);
    fields = { baslik: s("baslik"), metin: s("metin"), url: s("url") };
  } else {
    const f = await request.formData().catch(() => null);
    if (!f) return NextResponse.json({ error: apiError.emptySharing }, { status: 400 });
    fields = { baslik: text(f.get("title")), metin: text(f.get("text")), url: text(f.get("url")) };
    for (const d of [...f.getAll("files"), ...f.getAll("dosya")])
      if (d instanceof File && d.size) files.push(d);
  }
  if (!fields.metin && !fields.url && !fields.baslik && !files.length) {
    return NextResponse.json({ error: apiError.emptySharing }, { status: 400 });
  }
  const additions: ChatAttachment[] = [];
  try {
    for (const d of files.slice(0, 10)) additions.push(await saveAttachment(d));
    await sendToChat(sharingText(fields), additions, Number(process.env.WEB_PORT ?? 4100));
  } catch (e) {
    const status = e instanceof LoadingError ? e.status : 502;
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
  // Tarayıcıdan (paylaşım hedefi) geldiyse sohbete dön; kestirmeye kısa JSON.
  if ((request.headers.get("accept") ?? "").includes("text/html")) {
    return NextResponse.redirect(new URL("/", request.url), 303);
  }
  return NextResponse.json({ ok: true, ek: additions.length });
}
