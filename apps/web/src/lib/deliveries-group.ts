// Teslimleri proje ve alt klasöre göre gruplar (saf; istemci ve testler). En son teslim alan proje
// önce; proje içinde kök dosyalar önce, alt klasörler en yeni dosyalarına göre sıralanır.
import type { Delivery } from "./deliveries";

export interface DeliveryFolder {
  /** Teslim klasörüne göre alt klasör ("" = kök). */
  folder: string;
  files: Delivery[];
}

export interface DeliveryProjectGroup {
  project: string;
  name: string;
  accentColor: string | null;
  count: number;
  /** En yeni dosyanın zamanı (ISO). */
  latest: string;
  folders: DeliveryFolder[];
}

const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const newestFirst = (a: Delivery, b: Delivery) => b.modifiedAt.localeCompare(a.modifiedAt);

export function groupDeliveries(files: Delivery[]): DeliveryProjectGroup[] {
  const byProject = new Map<string, Delivery[]>();
  for (const f of files) {
    const list = byProject.get(f.project) ?? [];
    list.push(f);
    byProject.set(f.project, list);
  }
  const groups: DeliveryProjectGroup[] = [];
  for (const [project, list] of byProject) {
    list.sort(newestFirst);
    const folders = new Map<string, Delivery[]>();
    for (const f of list) {
      const key = folderOf(f.path);
      folders.set(key, [...(folders.get(key) ?? []), f]);
    }
    const first = list[0]!;
    groups.push({
      project,
      name: first.projectName,
      accentColor: first.accentColor,
      count: list.length,
      latest: first.modifiedAt,
      folders: [...folders]
        .map(([folder, fs]) => ({ folder, files: fs }))
        .sort(
          (a, b) =>
            Number(a.folder !== "") - Number(b.folder !== "") ||
            b.files[0]!.modifiedAt.localeCompare(a.files[0]!.modifiedAt),
        ),
    });
  }
  return groups.sort((a, b) => b.latest.localeCompare(a.latest));
}

/** Arama: dosya yolu ya da proje adı içinde geçen (Türkçe küçük harf). */
export function matchesQuery(f: Delivery, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("tr");
  return (
    !q ||
    f.path.toLocaleLowerCase("tr").includes(q) ||
    f.projectName.toLocaleLowerCase("tr").includes(q)
  );
}
