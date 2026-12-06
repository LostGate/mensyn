import { describe, expect, it } from "vitest";
import {
  applyProposal,
  decisionLine,
  readManagedBlock,
  renderOutputsBlock,
  upsertManagedBlock,
} from "./memory-write";

describe("upsertManagedBlock", () => {
  it("işaretçi yoksa başlıklı bölümü değiştirir, sonraki başlığı korur", () => {
    const text = "# D\n\n## Açık görevler\n- eski\n\n## Engeller\n- a\n";
    const out = upsertManagedBlock(text, "gorevler", "## Yeni\n- x", "## Açık görevler");
    expect(out).toContain(
      "<!-- workspace:gorevler -->\n## Yeni\n- x\n<!-- /workspace:gorevler -->",
    );
    expect(out).not.toContain("- eski");
    expect(out).toContain("## Engeller\n- a");
  });
  it("işaretçi varsa yalnızca bloğu günceller", () => {
    const first = upsertManagedBlock("# D\n", "b", "bir");
    const second = upsertManagedBlock(first + "\nson satır\n", "b", "iki");
    expect(readManagedBlock(second, "b")).toBe("iki");
    expect(second).toContain("son satır");
    expect(second.match(/<!-- workspace:b -->/g)).toHaveLength(1);
  });
  it("başlık da yoksa sona ekler", () => {
    expect(upsertManagedBlock("# D\nmetin", "b", "x")).toBe(
      "# D\nmetin\n\n<!-- workspace:b -->\nx\n<!-- /workspace:b -->\n",
    );
  });
});

describe("applyProposal", () => {
  it("ekle sona ekler", () => {
    expect(applyProposal("# N\n", { file: "notlar", op: "ekle", text: "- a", old: null })).toBe(
      "# N\n\n- a\n",
    );
  });
  it("degistir birebir metni değiştirir, bulamazsa null", () => {
    const p = { file: "teknik", op: "degistir" as const, text: "33:1", old: "30:1" };
    expect(applyProposal("oran 30:1", p)).toBe("oran 33:1");
    expect(applyProposal("oran 25:1", p)).toBeNull();
  });
});

describe("yardımcılar", () => {
  it("karar satırı biçimi", () => {
    expect(decisionLine("A  seçildi", "", "Koordinatör", "2026-09-26")).toBe(
      "- 2026-09-26 · A seçildi · — · — · Koordinatör",
    );
  });
  it("çıktılar bölümü aynı görevin eski satırlarını yeniler", () => {
    const first = renderOutputsBlock(null, "Görev", ["a.md"]);
    const again = renderOutputsBlock(first, "Görev", ["a.md", "b.md"]);
    expect(again.match(/— Görev/g)).toHaveLength(2);
    expect(renderOutputsBlock(null, "G", [])).toContain("- (yok)");
  });
});
