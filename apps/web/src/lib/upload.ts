// Sohbet eki kaydetme (sunucu): `veri/yuklemeler/<YYYY-AA>/<kısa-kimlik>-<ad>`. Hem yükleme hem
// paylaşım (telefondan "Jarvis'e gönder") kullanır.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  BLOCKED_UPLOAD,
  UPLOAD_MAX_BYTES,
  safeFileName,
  uploadsDir,
  type Attachment,
} from "@workspace/shared/uploads";
import { helperLibText } from "./strings-lib";

export class LoadingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function saveAttachment(file: File): Promise<Attachment> {
  if (file.size > UPLOAD_MAX_BYTES) throw new LoadingError(helperLibText.fileLarge, 413);
  const name = safeFileName(file.name || "paylasim");
  if (BLOCKED_UPLOAD.test(name)) throw new LoadingError(helperLibText.typeNotAccepted, 415);
  const month = new Date().toISOString().slice(0, 7);
  const rel = `${month}/${crypto.randomUUID().slice(0, 8)}-${name}`;
  const root = uploadsDir(process.env.DB_PATH ?? "");
  mkdirSync(join(root, month), { recursive: true });
  writeFileSync(join(root, ...rel.split("/")), Buffer.from(await file.arrayBuffer()));
  return { name: name, path: rel, size: file.size, mime: file.type || "application/octet-stream" };
}
