// mini-kure.js, sohbetteki küre çiziminin (live-light.ts) paketlenmiş kopyasıdır; kaynak değişip paket
// yenilenmezse mini gösterge yine eski görünümde kalır. Yenilemek için: npm run kure -w @workspace/desktop
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { describe, expect, it } from "vitest";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

describe("mini-kure.js", () => {
  it("live-light.ts ile güncel", () => {
    const result = buildSync({
      absWorkingDir: path("./"),
      entryPoints: ["../web/src/components/voice/live-light.ts"],
      bundle: true,
      format: "iife",
      globalName: "Kure",
      target: "es2022",
      write: false,
    });
    const line = (s: string) => s.replace(/\r\n/g, "\n");
    expect(line(readFileSync(path("./mini-kure.js"), "utf8"))).toBe(
      line(result.outputFiles[0]!.text),
    );
  });
});
