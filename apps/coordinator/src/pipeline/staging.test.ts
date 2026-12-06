import { describe, expect, it } from "vitest";
import { runStaging, type RunOptions, type StagingDeps } from "./staging";

function fakeDeps(failAt?: string, deployOk = true) {
  const ran: string[] = [];
  let t = 0;
  const deps: StagingDeps = {
    run: async (command: string, _opts: RunOptions) => {
      ran.push(command);
      return {
        code: failAt && command.includes(failAt) ? 1 : 0,
        output: `${command} çıktısı`,
        timedOut: false,
      };
    },
    deployCheck: async () => ({ ok: deployOk, output: deployOk ? "sağlık tamam" : "sağlık yok" }),
    now: () => (t += 10),
  };
  return { deps, ran };
}

describe("deneme ortamı", () => {
  it("tüm adımlar geçerse kurulum da denenir", async () => {
    const { deps, ran } = fakeDeps();
    const r = await runStaging("C:/wt", deps);
    expect(r.ok).toBe(true);
    expect(r.steps.map((s) => s.name)).toEqual([
      "Dependencies",
      "Tests",
      "Type check",
      "Lint",
      "Web build",
      "Staging deploy",
    ]);
    expect(ran).toContain("npm test");
  });

  it("ilk başarısız adımda durur", async () => {
    const { deps, ran } = fakeDeps("lint");
    const r = await runStaging("C:/wt", deps);
    expect(r.ok).toBe(false);
    expect(r.steps.at(-1)).toMatchObject({ name: "Lint", ok: false });
    expect(ran).not.toContain("npm run build:web");
  });

  it("kurulum sağlık kontrolünden geçmezse başarısızdır", async () => {
    const { deps } = fakeDeps(undefined, false);
    const r = await runStaging("C:/wt", deps);
    expect(r.ok).toBe(false);
    expect(r.steps.at(-1)).toMatchObject({
      name: "Staging deploy",
      ok: false,
      output: "sağlık yok",
    });
  });

  it("iptal edilirse yeni adım başlatmaz", async () => {
    const { deps, ran } = fakeDeps();
    const abort = new AbortController();
    abort.abort();
    const r = await runStaging("C:/wt", deps, abort.signal);
    expect(r.ok).toBe(false);
    expect(ran).toHaveLength(0);
  });
});
