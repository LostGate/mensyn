// Sohbet eki yükleme: tek dosya (multipart), en çok 50 MB, çalıştırılabilir dosya yok.
// `veri/yuklemeler/<YYYY-AA>/<kısa-kimlik>-<ad>` altına yazılır; mesajla birlikte gönderilecek
// ek bilgisini döndürür.
import { NextResponse } from "next/server";
import { apiError } from "@/lib/strings-api";
import { LoadingError, saveAttachment } from "@/lib/upload";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File))
    return NextResponse.json({ error: apiError.fileNotArrived }, { status: 400 });
  try {
    return NextResponse.json(await saveAttachment(file), { status: 201 });
  } catch (e) {
    if (e instanceof LoadingError)
      return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
