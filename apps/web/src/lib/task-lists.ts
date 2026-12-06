// Sohbetteki iş listeleri (saf): iş gidişatındaki süren ve kontrol bekleyen işler, proje başlığı
// altında gruplanır; her iş kendi kartında adımları ve ilerleme oranıyla durur. Projeler karışmaz:
// proje sohbeti yalnız kendi işlerini, Genel sohbet hepsini (son konuşulan proje üstte) gösterir.
import { type TaskStep, intervalText } from "@workspace/shared";
import type { ProgressAnswer } from "./task-progress-data";
import { local } from "./language";
import { texts } from "./strings";

export interface ListProject {
  slug: string;
  name: string;
  color: string | null;
  /** Ana checkout yolu: klasör adı da proje etiketi sayılır ("sistem" → Workspace). */
  repoPath?: string;
}

export type TaskCardStatus = "suruyor" | "bekliyor" | "bitti";

export interface TaskCard {
  no: number;
  rol: string;
  /** Çalışanın görünen adı. */
  calisan: string;
  baslik: string;
  durum: TaskCardStatus;
  adimlar: TaskStep[];
  complete: number;
  total: number;
  /** Şu an ne yapıyor (canlı kart metni, yoksa son ara sonuç); biten işte null. */
  simdi: string | null;
  sureMs: number;
  /** Kalan süre aralığı ("10–20 dk"); tahmin yoksa ya da iş bittiyse null. */
  kalan: string | null;
}

export interface TaskGroup {
  /** Proje slug'ı; projesiz işlerde null. */
  slug: string | null;
  ad: string;
  renk: string | null;
  isler: TaskCard[];
}

/** Projesiz işin grup adı (arayüz dilinde). */
export const noProjectName = () => texts.sohbet.genel;

/** Proje etiketi ("Workspace", "sistem", "robot-projesi") → kayıtlı proje; bilinmiyorsa null. */
export function findProject(
  label: string | null | undefined,
  projects: readonly ListProject[],
): ListProject | null {
  if (!label) return null;
  const e = label
    .trim()
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  const folder = (p: string | undefined) =>
    (p ?? "")
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .at(-1)
      ?.toLowerCase() ?? "";
  return (
    projects.find((p) => p.slug === e || p.name.toLowerCase() === e || folder(p.repoPath) === e) ??
    null
  );
}

/** Bilinmeyen etiket olduğu gibi, baş harfi büyük gösterilir ("yeni-site" → "Yeni site"). */
function labelName(label: string): string {
  const t = label.replace(/[-_]+/g, " ").trim();
  return t.charAt(0).toLocaleUpperCase(local()) + t.slice(1);
}

export function taskLists(
  g: Pick<ProgressAnswer, "tasks" | "adlar" | "simdi">,
  projects: readonly ListProject[],
  /** Sohbetin projesi (slug); null → Genel sohbet. */
  selected: string | null,
): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  for (const i of g.tasks) {
    const p = findProject(i.project, projects);
    const key = p?.slug ?? (i.project ? `?${i.project.toLowerCase()}` : "");
    let group = groups.get(key);
    if (!group) {
      group = {
        slug: p?.slug ?? null,
        ad: p?.name ?? (i.project ? labelName(i.project) : noProjectName()),
        renk: p?.color ?? null,
        isler: [],
      };
      groups.set(key, group);
    }
    const steps = i.steps ?? [];
    group.isler.push({
      no: i.no,
      rol: i.role,
      calisan: g.adlar[i.role] ?? i.role,
      baslik: i.topic,
      durum: i.done ? "bitti" : i.status === "bekliyor" ? "bekliyor" : "suruyor",
      adimlar: steps,
      complete: steps.filter((a) => a.status === "bitti").length,
      total: steps.length,
      simdi: i.done ? null : (g.simdi[i.role] ?? i.simdi),
      sureMs: i.sureMs,
      kalan: !i.done && i.tahmin ? intervalText(i.tahmin) : null,
    });
  }
  let list = [...groups.values()];
  if (selected) list = list.filter((x) => x.slug === selected);
  // Süren işi olan proje üstte; kendi içinde iş sırası gidişattaki gibi (süren, sonra biten).
  const ongoing = (x: TaskGroup) => x.isler.some((k) => k.durum !== "bitti");
  return list.sort((a, b) => Number(ongoing(b)) - Number(ongoing(a)));
}

export interface ListSummary {
  ongoing: number;
  biten: number;
  complete: number;
  total: number;
}

/** Panel başlığı: kaç iş sürüyor / bitti ve süren işlerin toplam adım oranı. */
export function listSummary(groups: readonly TaskGroup[]): ListSummary {
  const tasks = groups.flatMap((x) => x.isler);
  const ongoing = tasks.filter((k) => k.durum !== "bitti");
  return {
    ongoing: ongoing.length,
    biten: tasks.length - ongoing.length,
    complete: ongoing.reduce((t, k) => t + k.complete, 0),
    total: ongoing.reduce((t, k) => t + k.total, 0),
  };
}
