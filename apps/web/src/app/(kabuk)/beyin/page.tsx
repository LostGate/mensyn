// Beyin (2026-12-05): bilgi deposunu (kimlik, kurallar, playbook'lar, dersler, proje hafızaları, referanslar)
// okuma ve düzenleme sayfası. Ağaç ve seçili dosya ilk boyamada sunucudan gelir; gerisi /api/brain.
import { listBrainFiles, readBrainFile } from "@workspace/shared/brain-files";
import { BrainView } from "@/components/brain/brain-view";
import { brainContext } from "@/lib/brain-server";

export const dynamic = "force-dynamic";

export default async function BrainPage({
  searchParams,
}: {
  searchParams: Promise<{ dosya?: string | string[] }>;
}) {
  const q = await searchParams;
  const id = Array.isArray(q.dosya) ? q.dosya[0] : q.dosya;
  const ctx = brainContext();
  const files = ctx ? listBrainFiles(ctx) : [];
  const file = ctx && id ? readBrainFile(ctx, id) : null;
  return <BrainView initialFiles={files} initialFile={file} />;
}
