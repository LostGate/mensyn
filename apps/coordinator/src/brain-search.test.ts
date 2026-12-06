import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { searchBrain, fold, fromLineMessage } from "./brain-search";

const root = mkdtempSync(join(tmpdir(), "ws-kayit-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const line = (o: object) => JSON.stringify(o);
mkdirSync(join(root, "C--workspace"));
mkdirSync(join(root, "C--workspace-projeler-roblox"));
writeFileSync(
  join(root, "C--workspace", "a.jsonl"),
  [
    line({ type: "custom-title", customTitle: "x" }),
    line({
      type: "user",
      sessionId: "s1",
      timestamp: "2026-10-20T01:00:00Z",
      message: { role: "user", content: "Çalışma klasörünü kapat" },
    }),
    line({
      type: "assistant",
      sessionId: "s1",
      timestamp: "2026-10-20T01:01:00Z",
      message: {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "calisma gizli düşünce" },
          { type: "text", text: "Tamam, çalışma klasörü kapandı." },
        ],
      },
    }),
    line({
      type: "user",
      sessionId: "s1",
      message: {
        role: "user",
        content: [{ type: "tool_result", content: "calisma araç çıktısı" }],
      },
    }),
    "bozuk satır {",
  ].join("\n"),
);
writeFileSync(
  join(root, "C--workspace-projeler-roblox", "b.jsonl"),
  line({
    type: "user",
    sessionId: "s2",
    message: { role: "user", content: "Rojo portu 34874 çalışma" },
  }),
);

describe("beyin ara", () => {
  it("Türkçe harfleri ve büyük harfi katlar", () => {
    expect(fold("ÇALIŞMA Öğün")).toBe("calisma ogun");
  });

  it("yalnız kullanıcı/asistan metnini okur; düşünce, araç çıktısı ve bozuk satır atlanır", () => {
    expect(fromLineMessage("bozuk")).toBeNull();
    expect(fromLineMessage(line({ type: "custom-title" }))).toBeNull();
    expect(
      fromLineMessage(
        line({ type: "user", message: { content: [{ type: "tool_result", content: "x" }] } }),
      ),
    ).toBeNull();
  });

  it("tüm sözcükleri arar, proje ve rol süzgecine uyar", async () => {
    const all = await searchBrain("calisma klasor", { kok: root });
    expect(all.map((r) => r.rol)).toEqual(["assistant", "user"]);
    expect(all[0]!.parca).toContain("çalışma klasörü kapandı");
    expect(all.some((r) => r.parca.includes("gizli") || r.parca.includes("araç"))).toBe(false);

    expect(await searchBrain("calisma", { kok: root, proje: "roblox" })).toMatchObject([
      { oturum: "s2", proje: "C--workspace-projeler-roblox" },
    ]);
    expect(await searchBrain("calisma", { kok: root, rol: "assistant" })).toHaveLength(1);
    expect(await searchBrain("calisma", { kok: root, limit: 1 })).toHaveLength(1);
    expect(await searchBrain("yokboylebirsey", { kok: root })).toEqual([]);
  });
});
