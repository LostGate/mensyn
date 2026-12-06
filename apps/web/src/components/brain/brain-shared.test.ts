import { describe, expect, it } from "vitest";
import type { BrainFileEntry } from "@workspace/shared/brain-files";
import { groupByDay, makeResolver, shortTitles } from "./brain-shared";

const f = (id: string, title = id): BrainFileEntry => ({
  id,
  category: "lessons",
  folder: "",
  name: id.split("/").at(-1)!,
  title,
  mtime: 0,
  size: 1,
});

describe("beyin istemci yardımcıları", () => {
  it("[[not]] ve göreli bağlantı çözümü; en yakın klasör önde", () => {
    const files = [
      f("lessons/code.md"),
      f("rules/playbooks/code.md"),
      f("rules/playbooks/design.md", "Work type: Design"),
      f("projects/robot-projesi/decisions.md"),
    ];
    const r = makeResolver(files, "rules/playbooks/design.md");
    expect(r("code")).toBe("rules/playbooks/code.md");
    expect(r("robot-projesi/decisions")).toBe("projects/robot-projesi/decisions.md");
    expect(r("../../lessons/code.md")).toBe("lessons/code.md");
    expect(r("work type: design")).toBe("rules/playbooks/design.md");
    expect(r("yok")).toBeNull();
    expect(r("https://example.com")).toBeNull();
  });

  it("kısa ad: kardeşlerin ortak öneki ve sondaki parantez atılır", () => {
    const m = shortTitles([
      { id: "a", title: "Work type: Code (scripts, apps)" },
      { id: "b", title: "Work type: Design (3D modelling, CAD" },
      { id: "c", title: "Work type: Video" },
    ]);
    expect([...m.values()]).toEqual(["Code", "Design", "Video"]);
    expect(shortTitles([{ id: "x", title: "Tek: başlık" }]).get("x")).toBe("Tek: başlık");
  });

  it("geçmiş güne göre gruplanır", () => {
    const now = new Date("2026-12-05T12:00:00");
    const e = (date: string) => ({ rev: date, short: "", date, message: "", author: "" });
    const g = groupByDay(
      [e("2026-12-05T10:00:00"), e("2026-12-04T09:00:00"), e("2026-11-30T09:00:00")],
      { today: "Bugün", yesterday: "Dün" },
      "tr-TR",
      now,
    );
    expect(g.map((x) => x.label)).toEqual(["Bugün", "Dün", "30 Kasım"]);
  });
});
