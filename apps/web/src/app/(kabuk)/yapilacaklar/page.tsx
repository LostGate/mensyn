// Yapılacaklar (2026-11-14): kullanıcının kişisel panosu. Dört sütun (Yapılacak · Sürüyor · Bekliyor ·
// Yapıldı), kartlar sürüklenir, tek tıkla Yapıldı. Koordinatör `yapilacak` komutuyla kart ekler;
// pano /api/live "yapilacak" olayıyla tazelenir. ?gorunum=hafta "Bu hafta" filtresini açar.
import { todoList, type Todo } from "@workspace/db";
import { PageHeader } from "@/components/page-header";
import { Board, type BoardLabel } from "@/components/todos/board";
import { getDb } from "@/lib/db";
import { todoText } from "@/lib/strings";
import { getProjects } from "@/lib/queries";

export const dynamic = "force-dynamic";

function readCards(): Todo[] {
  try {
    return todoList(getDb());
  } catch {
    // tablo henüz yok: koordinatör yeni sürümle açılınca migrasyon kurar
    return [];
  }
}

export default async function TodosPage({
  searchParams,
}: {
  searchParams: Promise<{ gorunum?: string }>;
}) {
  const q = await searchParams;
  const projects = getProjects();
  const labels: BoardLabel[] = [
    ...projects.map((p) => ({ slug: p.slug, ad: p.name, renk: p.accentColor })),
    { slug: "kisisel", ad: todoText.personal, renk: "teal" },
  ];
  return (
    <>
      <PageHeader wide title={todoText.baslik} description={todoText.aciklama} />
      <Board baslangic={readCards()} etiketler={labels} hafta={q.gorunum === "hafta"} />
    </>
  );
}
