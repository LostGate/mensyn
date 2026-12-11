import { describe, expect, it } from "vitest";
import { join } from "node:path";
import type { CourseTask } from "@workspace/shared";
import {
  absolutePaths,
  parseDelivery,
  repoFolder,
  resultFiles,
  taskResultCard,
  type ResultFs,
} from "./task-result";
import { doneLine } from "./meeting-data";

const ROOT = "C:\\Workspace";

/** Sahte disk: dosya → boyut, klasör → içindekiler. Çözüm yalnız bilinen dosyaları kabul eder. */
function fakeFs(files: Record<string, number>, dirs: Record<string, string[]> = {}): ResultFs {
  const key = (p: string) =>
    join(p)
      .replace(/[\\/]+$/, "")
      .toLowerCase();
  const fileMap = new Map(Object.entries(files).map(([p, s]) => [key(p), { p: join(p), s }]));
  const dirMap = new Map(Object.entries(dirs).map(([p, l]) => [key(p), l]));
  return {
    resolveFile: (p) => fileMap.get(key(p))?.p ?? null,
    isDir: (p) => dirMap.has(key(p)),
    list: (d) => dirMap.get(key(d)) ?? [],
    size: (p) => fileMap.get(key(p))?.s ?? 0,
  };
}

const task = (o: Partial<CourseTask>): CourseTask => ({
  no: 181,
  role: "calisan2",
  project: "workspace",
  topic: "chat-table-layout",
  repo: "system",
  status: "onay",
  givenAt: 0,
  updatedAt: Date.UTC(2026, 11, 5, 4, 0),
  interimStatus: null,
  title: "Sohbet tabloları",
  ...o,
});

describe("parseDelivery", () => {
  it("splits the Done summary from the Files segment and stops at the next labelled segment", () => {
    const p = parseDelivery(
      "[workspace] [#181] Done: Tablolar düzeldi. · Files: apps/web/a.ts, markdown.tsx · Kareler: C:\\Workspace\\x\\\nEvidence: ok",
    );
    expect(p.summary).toBe("Tablolar düzeldi.");
    expect(p.files).toEqual(["apps/web/a.ts", "markdown.tsx"]);
  });

  it("accepts the Turkish labels and a Files line of its own", () => {
    expect(parseDelivery("Bitti: Rapor hazır · Dosyalar: rapor.pdf").files).toEqual(["rapor.pdf"]);
    const own = parseDelivery(
      "Done: Yol haritası main'de\nFiles: arastirma/plan.md (§1 tablo), .memory/status.md",
    );
    expect(own.summary).toBe("Yol haritası main'de");
    expect(own.files).toEqual(["arastirma/plan.md", "§1", "tablo", ".memory/status.md"]);
  });

  it("returns nothing for text without a delivery line", () => {
    expect(parseDelivery("testler koşuyor")).toEqual({ summary: null, files: [] });
  });
});

describe("absolutePaths", () => {
  it("finds Windows paths and trims trailing punctuation", () => {
    expect(
      absolutePaths(
        "kareler C:\\Workspace\\system\\deliverables\\tablo\\. ve C:/Workspace/data/temp/a.png, bitti",
      ),
    ).toEqual(["C:\\Workspace\\system\\deliverables\\tablo\\", "C:/Workspace/data/temp/a.png"]);
  });
});

describe("resultFiles", () => {
  it("expands a folder one level, skips hidden and refused files, and removes duplicates", () => {
    const dir = "C:\\Workspace\\system\\deliverables\\tablo";
    const fs = fakeFs(
      { [`${dir}\\once.png`]: 10, [`${dir}\\rapor.pdf`]: 20 },
      { [dir]: [".gizli", "once.png", "rapor.pdf", "bilinmeyen.bin"] },
    );
    const out = resultFiles([`${dir}\\`, `${dir}\\once.png`, "C:\\yok\\x.png"], fs);
    expect(out.map((d) => [d.name, d.fileType, d.size])).toEqual([
      ["once.png", "gorsel", 10],
      ["rapor.pdf", "pdf", 20],
    ]);
  });
});

describe("taskResultCard", () => {
  it("builds the same card as sonuc_goster: title, summary, files and branch", () => {
    const dir = "C:\\Workspace\\system\\deliverables\\sohbet-tablo";
    const fs = fakeFs(
      { [`${dir}\\sonra-1366.png`]: 5, [`${dir}\\sonra.pdf`]: 7 },
      { [dir]: ["sonra-1366.png", "sonra.pdf"] },
    );
    const card = taskResultCard(
      task({
        deliveredAt: Date.UTC(2026, 11, 5, 4, 32),
        result: `Done: Bölünme düzeldi. · Files: apps/web/src/components/chat/stream-table.ts, chat.css · Kareler: ${dir}\\\nEvidence: ${dir}\\sonra-1366.png`,
      }),
      ROOT,
      fs,
    );
    expect(card).toMatchObject({
      id: "is-181",
      kind: "sonuc",
      at: "2026-12-05T04:32:00.000Z",
      title: "Sohbet tabloları",
      text: "Bölünme düzeldi.",
    });
    expect(card.items).toEqual([
      {
        kind: "dosya",
        path: `${dir}\\sonra-1366.png`,
        name: "sonra-1366.png",
        size: 5,
        fileType: "gorsel",
      },
      { kind: "dosya", path: `${dir}\\sonra.pdf`, name: "sonra.pdf", size: 7, fileType: "pdf" },
      {
        kind: "kod",
        branch: "calisan2/chat-table-layout",
        repo: "system",
        files: ["apps/web/src/components/chat/stream-table.ts", "chat.css"],
      },
    ]);
  });

  it("resolves repo-relative documents and data\\temp paths, never dot folders", () => {
    const repo = repoFolder(ROOT, "ornek-tez")!;
    const fs = fakeFs({
      [join(repo, "arastirma", "plan.md")]: 3,
      [join(repo, ".memory", "status.md")]: 1,
      [join(ROOT, "data", "temp", "wire", "report.md")]: 2,
    });
    const card = taskResultCard(
      task({
        repo: "ornek-tez",
        project: "ornek-tez",
        topic: "plan",
        result:
          "Done: Plan hazır. Ayrıntı: data/temp/wire/report.md · Files: arastirma/plan.md (§1), .memory/status.md",
      }),
      ROOT,
      fs,
    );
    expect(
      card.items.filter((o) => o.kind === "dosya").map((o) => o.kind === "dosya" && o.name),
    ).toEqual(["report.md", "plan.md"]);
  });

  it("falls back to the first line and the topic when there is no delivery block or title", () => {
    const card = taskResultCard(
      task({ title: null, topic: null, repo: null, result: "Kapatıldı: gerek kalmadı" }),
      ROOT,
      fakeFs({}),
    );
    expect(card).toMatchObject({ title: "#181", text: "Kapatıldı: gerek kalmadı", items: [] });
  });
});

describe("doneLine", () => {
  it("reads the English Done line as well as Bitti", () => {
    expect(doneLine("[workspace] #182\nDone: Model denemesi yapıldı · Files: a.md")).toBe(
      "Model denemesi yapıldı",
    );
  });
});
