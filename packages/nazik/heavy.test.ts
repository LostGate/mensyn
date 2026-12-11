import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { heavyCommand, hookDecision, serverCommand } from "./heavy.mjs";

const heavy = (k: string) => heavyCommand(k).agir as boolean;
const suggestion = (k: string) => heavyCommand(k).suggestion as string;

describe("ağır komut tanıma", () => {
  it("tam test koşusu ağır; tek dosya ya da filtreli koşu hafif", () => {
    for (const k of [
      "npm test",
      "npm t",
      "npm run test",
      "npm run test:e2e",
      "npm test -w apps/web",
      "npx vitest run",
      "npx vitest",
      "npx vitest run --project web",
      "npx vitest run -t 'kanca'",
      "node node_modules/vitest/vitest.mjs run",
      "npx jest",
      "npx playwright test",
      "npm test 2>&1 | tail -30",
    ])
      expect(heavy(k), k).toBe(true);
    for (const k of [
      "npm test -- packages/nazik/heavy.test.ts",
      "npx vitest run src/a.test.ts",
      "npx vitest run -t kanca src/a.test.ts",
      "yarn test src/x.test.ts",
      "npx vitest --version",
      "npx vitest list",
    ])
      expect(heavy(k), k).toBe(false);
  });

  it("derleme, paketleme, render, yük/benchmark betikleri ağır", () => {
    for (const k of [
      "npm run build",
      "npm run build:web",
      "npm run typecheck",
      "npm run paket",
      "pnpm build",
      "npx tsc --noEmit",
      "tsc -p apps/web",
      "next build",
      "npx next build --profile",
      "npx electron-builder --win",
      "npx remotion render Main out.mp4",
      "blender -b sahne.blend --python r.py",
      String.raw`& "C:\Program Files\Blender Foundation\Blender 5.1\blender.exe" -b x.blend`,
      "python ComfyUI/main.py --listen",
      "node C:/Workspace/veri/gecici/cad-projesi-web-f5/yuk.mjs",
      "node scripts/bench-sira.mjs",
      "node tarama.mjs --sayfa 50",
      "npx autocannon -c 100 http://127.0.0.1:3000",
    ])
      expect(heavy(k), k).toBe(true);
  });

  it("hafif işler, nazik'ten geçenler ve metin içindeki komut adları etkilenmez", () => {
    for (const k of [
      "npm run lint",
      "npx eslint .",
      "npm install",
      "git status && git log --oneline -5",
      'git commit -m "npm test; npx tsc"',
      "grep -n vitest package.json",
      "blender --version",
      "npx tsc --version",
      "nazik calistir -- npm test",
      "cd x && nazik calistir -- npx vitest run",
      "throttle run -- npm test",
      "cd x && throttle run --label t -- npx vitest run",
      "cad run render.py",
      "work land",
      "throttle jobs",
      "npm test # throttle-light",
      "cad calistir render.py",
      "calisma teslim",
      "nazik isler",
      "cat <<'EOF'\nnpm test\nnpx tsc\nEOF\necho tamam",
      "echo hazır # npm test",
      "npm test # nazik-hafif",
      "node scripts/team-check.mts",
    ])
      expect(heavy(k), k).toBe(false);
  });

  it("öneri: ağır parçanın başına `throttle run -- ` eklenir; ortam ataması ve timeout önde kalır", () => {
    expect(suggestion("npm test")).toBe("throttle run -- npm test");
    expect(suggestion("cd x && npm run build 2>&1 | tail -20")).toBe(
      "cd x && throttle run -- npm run build 2>&1 | tail -20",
    );
    expect(suggestion("FOO=1 npx tsc --noEmit")).toBe("FOO=1 throttle run -- npx tsc --noEmit");
    expect(suggestion("timeout 600 npm test")).toBe("timeout 600 throttle run -- npm test");
    expect(suggestion("npm run typecheck; npm test")).toBe(
      "throttle run -- npm run typecheck; throttle run -- npm test",
    );
    expect(suggestion("npm test 2>&1 | Select-Object -Last 30")).toBe(
      "throttle run -- npm test 2>&1 | Select-Object -Last 30",
    );
  });

  it("kanca: Bash/PowerShell'de ağırsa reddeder ve doğru komutu söyler; diğer araçlara karışmaz", () => {
    const k = hookDecision({ tool_name: "Bash", tool_input: { command: "npx vitest run" } });
    expect(k.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(k.hookSpecificOutput.permissionDecisionReason).toContain(
      "Run this instead: throttle run -- npx vitest run",
    );
    expect(
      hookDecision({ tool_name: "PowerShell", tool_input: { command: "npm run build" } }),
    ).toBeTruthy();
    expect(hookDecision({ tool_name: "Bash", tool_input: { command: "npm run lint" } })).toBeNull();
    expect(hookDecision({ tool_name: "Read", tool_input: { file_path: "npm test" } })).toBeNull();
    expect(hookDecision({ tool_name: "Bash", tool_input: {} })).toBeNull();
  });

  it("kapanmayan komut (dev/önizleme sunucusu, watch, Electron) tanınır; ağır sayılmaz", () => {
    const reason = (k: string) =>
      (serverCommand(k) as { reason: string }[]).map((x) => x.reason).join(", ");
    for (const [k, n] of [
      ["npm run dev", "npm run dev"],
      ["npm start", "npm run start"],
      ["npm run dev -w apps/web -- --port 4102", "npm run dev"],
      ["pnpm dev", "pnpm run dev"],
      ["yarn preview", "yarn run preview"],
      ["npm run build:watch", "npm run build:watch"],
      ["npm run build -- --watch", "npm run build -- --watch"],
      ["npx next dev", "next dev"],
      ["next start -p 3000", "next start"],
      ["npx vite", "vite"],
      ["vite --port 5173", "vite"],
      ["npx vite preview", "vite preview"],
      ["electron .", "Electron penceresi"],
      ["npx electron apps/desktop", "Electron penceresi"],
      ["npx electron-vite dev", "electron-vite dev"],
      ["npx tsc -w", "tsc --watch"],
      ["npx vitest watch", "vitest watch"],
      ["npx jest --watch", "jest --watch"],
      ["node --watch server.mjs", "node --watch"],
      ["npx remotion studio", "remotion studio"],
      ["python -m http.server 8000", "python -m http.server"],
      ["cd apps/web && WEB_PORT=4102 npm run dev", "npm run dev"],
    ])
      expect(reason(k), k).toBe(n);
    for (const k of [
      "npm test",
      "npm run build",
      "vite build",
      "npx next build",
      "npx tsc --noEmit",
      "npx vitest run",
      "npx electron --version",
      "npm run devtools",
      "node scripts/dev.mjs",
      "git status",
      "npm run dev # nazik-hafif",
    ])
      expect(reason(k), k).toBe("");
    for (const k of ["npm run dev", "npm run build:watch", "npx vite", "electron ."])
      expect(heavy(k), k).toBe(false);
  });

  it("nazik calistir -- <kapanmayan komut> işaretlenir (--kapanir hariç)", () => {
    expect(serverCommand("nazik calistir -- npm run dev")).toEqual([
      { reason: "npm run dev", throttled: true },
    ]);
    expect(serverCommand("nazik calistir --etiket web -- npx next dev")).toEqual([
      { reason: "next dev", throttled: true },
    ]);
    expect(
      serverCommand('node "C:/Workspace/sistem/packages/nazik/cli.mjs" calistir -- vite'),
    ).toEqual([{ reason: "vite", throttled: true }]);
    expect(serverCommand("nazik calistir --kapanir -- npm start")).toEqual([]);
    expect(serverCommand("nazik calistir -- npm test")).toEqual([]);
    // yeni ad (takma ad): aynı kural
    expect(serverCommand("throttle run -- npm run dev")).toEqual([
      { reason: "npm run dev", throttled: true },
    ]);
    expect(serverCommand("throttle run --exits -- npm start")).toEqual([]);
  });

  it("kanca: nazik'le açılan deneme sunucusunu reddeder, nedenini ve doğru yolu söyler", () => {
    const k = hookDecision({
      tool_name: "Bash",
      tool_input: { command: "nazik calistir -- npm run dev" },
    });
    expect(k.hookSpecificOutput.permissionDecision).toBe("deny");
    const reason = k.hookSpecificOutput.permissionDecisionReason;
    expect(reason).toContain("A dev server is not started with throttle (npm run dev)");
    expect(reason).toContain("run_in_background");
    expect(reason).toContain("throttle run --exits --");
    // nazik'siz dev sunucusu kancaya takılmaz
    expect(hookDecision({ tool_name: "Bash", tool_input: { command: "npm run dev" } })).toBeNull();
  });

  it.each(["hook.mjs", "kanca.mjs"])(
    "%s süreci: stdin'den kanca JSON'u okur, ağırsa ret JSON'u yazar; bozuk girdide sessiz",
    (file) => {
      const hook = fileURLToPath(new URL(`./${file}`, import.meta.url));
      const run = (input: string) =>
        spawnSync(process.execPath, [hook], { input: input, encoding: "utf8", windowsHide: true });
      const r = run(
        JSON.stringify({
          hook_event_name: "PreToolUse",
          tool_name: "Bash",
          tool_input: { command: "npm test" },
        }),
      );
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision).toBe("deny");
      const h = run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "git status" } }));
      expect(h.status).toBe(0);
      expect(h.stdout).toBe("");
      const b = run("bozuk");
      expect(b.status).toBe(0);
      expect(b.stdout).toBe("");
    },
  );
});
