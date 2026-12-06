import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  INTERRUPTED_VALIDITY_MS,
  interruptedNote,
  notifyInterrupted,
  saveInterrupted,
} from "./update-interrupted";

describe("canlı güncellemede kesilen koordinatör turları", () => {
  const dir = mkdtempSync(join(tmpdir(), "kesilen-"));
  const file = join(dir, "kesilen.json");
  afterEach(() => rmSync(file, { force: true }));

  it("kesilen oturumlar yeni süreçte bir kez bildirilir, kayıt silinir", () => {
    saveInterrupted(file, [null, "cargo-drop", "cargo-drop"], "b2", 1000);
    const incoming: [string | null, string][] = [];
    expect(notifyInterrupted(file, (p, m) => incoming.push([p, m]), 2000)).toBe(2);
    expect(incoming).toEqual([
      [null, interruptedNote()],
      ["cargo-drop", interruptedNote()],
    ]);
    expect(existsSync(file)).toBe(false);
    expect(notifyInterrupted(file, () => incoming.push([null, "x"]), 3000)).toBe(0);
    expect(incoming).toHaveLength(2);
  });

  it("kesilen yoksa dosya yazılmaz; eski kaydı siler", () => {
    saveInterrupted(file, ["x"], "b2", 1000);
    saveInterrupted(file, [], "b3", 2000);
    expect(existsSync(file)).toBe(false);
  });

  it("bayat ya da bozuk kayıt bildirilmez ve silinir", () => {
    saveInterrupted(file, [null], "b2", 1000);
    let n = 0;
    expect(notifyInterrupted(file, () => n++, 1000 + INTERRUPTED_VALIDITY_MS + 1)).toBe(0);
    writeFileSync(file, "{bozuk");
    expect(notifyInterrupted(file, () => n++)).toBe(0);
    expect(n).toBe(0);
    expect(existsSync(file)).toBe(false);
  });
});
