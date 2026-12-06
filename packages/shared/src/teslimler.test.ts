import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { deliveryRoots } from "./teslimler";

describe("deliveryRoots", () => {
  let root = "";
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("reads projects\\ when the old projeler path is a marker file", () => {
    root = mkdtempSync(join(tmpdir(), "deliveries-"));
    writeFileSync(join(root, "projeler"), "moved");
    mkdirSync(join(root, "projects", "arm"), { recursive: true });
    const keys = deliveryRoots(root, []).map((r) => r.key);
    expect(keys).toEqual(["arm"]);
  });
});
