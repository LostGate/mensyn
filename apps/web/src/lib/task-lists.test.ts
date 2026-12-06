import { describe, expect, it } from "vitest";
import type { TaskCourse } from "@workspace/shared";
import { taskLists, listSummary, findProject, type ListProject } from "./task-lists";

const PROJECTS: ListProject[] = [
  { slug: "workspace", name: "Workspace", color: "#6aabf1", repoPath: "C:\\Workspace\\sistem" },
  {
    slug: "robot-projesi",
    name: "Sample Robotics",
    color: "#e3a53b",
    repoPath: "C:/Workspace/projeler/robot-projesi",
  },
];

function task(o: Partial<TaskCourse> & { no: number; role: string }): TaskCourse {
  return {
    project: "workspace",
    topic: `İş ${o.no}`,
    status: "calisiyor",
    done: false,
    basladi: 0,
    sureMs: 60_000,
    asama: null,
    steps: null,
    simdi: null,
    tahmin: null,
    kapat: { status: "guvenli", items: [], surer: true },
    ...o,
  };
}
const input = (tasks: TaskCourse[], now: Record<string, string> = {}) => ({
  tasks: tasks,
  adlar: { calisan1: "Pixel", calisan6: "Mochi" } as Record<string, string>,
  simdi: now,
});

describe("projeBul", () => {
  it("slug, görünen ad, klasör adı ve köşeli etiket aynı projeye çıkar", () => {
    for (const e of ["workspace", "Workspace", "sistem", "[workspace]"])
      expect(findProject(e, PROJECTS)?.slug).toBe("workspace");
    expect(findProject("robot-projesi", PROJECTS)?.name).toBe("Sample Robotics");
    expect(findProject("bilinmeyen", PROJECTS)).toBeNull();
    expect(findProject(null, PROJECTS)).toBeNull();
  });
});

describe("isListeleri", () => {
  const two = [
    task({
      no: 1,
      role: "calisan6",
      project: "sistem",
      steps: [
        { text: "incele", status: "bitti" },
        { text: "yaz", status: "suruyor" },
        { text: "test", status: "bekliyor" },
      ],
    }),
    task({ no: 2, role: "calisan1", project: "robot-projesi", simdi: "son ara sonuç" }),
  ];

  it("iki projedeki iki iş ayrı gruplarda, proje adı ve rengiyle", () => {
    const g = taskLists(input(two, { calisan6: "Test çalıştırıyor" }), PROJECTS, null);
    expect(g.map((x) => [x.slug, x.ad, x.renk, x.isler.map((k) => k.no)])).toEqual([
      ["workspace", "Workspace", "#6aabf1", [1]],
      ["robot-projesi", "Sample Robotics", "#e3a53b", [2]],
    ]);
    const k = g[0]!.isler[0]!;
    expect([k.calisan, k.complete, k.total, k.durum, k.simdi]).toEqual([
      "Mochi",
      1,
      3,
      "suruyor",
      "Test çalıştırıyor",
    ]);
    // Canlı kart metni yoksa son ara sonuç; adım listesi yoksa oran 0/0.
    expect(g[1]!.isler[0]).toMatchObject({ simdi: "son ara sonuç", total: 0, adimlar: [] });
  });

  it("proje sohbeti yalnız kendi projesinin işlerini gösterir", () => {
    const g = taskLists(input(two), PROJECTS, "robot-projesi");
    expect(g).toHaveLength(1);
    expect(g[0]!.isler.map((k) => k.no)).toEqual([2]);
    expect(taskLists(input(two), PROJECTS, "baska")).toEqual([]);
  });

  it("biten iş bitti sayılır, süren işi olan proje üstte; projesiz iş Genel başlığında", () => {
    const g = taskLists(
      input([
        task({ no: 1, role: "calisan6", done: true, status: "teslim", simdi: "eski" }),
        task({ no: 2, role: "calisan1", project: null, status: "bekliyor" }),
        task({ no: 3, role: "calisan2", project: "yeni-site" }),
      ]),
      PROJECTS,
      null,
    );
    expect(g.map((x) => x.ad)).toEqual(["Genel", "Yeni site", "Workspace"]);
    expect(g[2]!.isler[0]).toMatchObject({ durum: "bitti", simdi: null });
    expect(g[0]!.isler[0]!.durum).toBe("bekliyor");
    expect(g[1]!.isler[0]!.calisan).toBe("calisan2");
    expect(listSummary(g)).toEqual({ ongoing: 2, biten: 1, complete: 0, total: 0 });
  });

  it("özet yalnız süren işlerin adımlarını toplar", () => {
    const g = taskLists(input(two), PROJECTS, null);
    expect(listSummary(g)).toEqual({ ongoing: 2, biten: 0, complete: 1, total: 3 });
  });

  it("kalan süre tahmini süren işte aralık olarak, biten ya da tahminsiz işte yok", () => {
    const estimate = { altMs: 10 * 60_000, ustMs: 20 * 60_000, dayanak: "adım hızına göre" };
    const g = taskLists(
      input([
        task({ no: 1, role: "calisan1", tahmin: estimate }),
        task({ no: 2, role: "calisan2" }),
        task({ no: 3, role: "calisan3", done: true, tahmin: estimate }),
      ]),
      PROJECTS,
      null,
    );
    expect(g[0]!.isler.map((k) => k.kalan)).toEqual(["10–20 dk", null, null]);
  });
});
