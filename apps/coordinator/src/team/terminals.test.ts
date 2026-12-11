import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { teamRoleList, terminalRoleList } from "@workspace/shared";
import { allowedOrigin, parseClientMessage, parseChatMessage, terminalRoleFromUrl } from "./server";
import {
  agentEnv,
  workerEnv,
  claudeArgs,
  permissionModeFor,
  effectiveSize,
  taskTypesFolder,
  ruleFolder,
  rolePrompt,
  stripTerminalReplies,
  terminalEnv,
  coreLockSettings,
  writeRoleFiles,
  teamMcpServers,
  TeamTerminals,
} from "./terminals";

// Depodaki istem dosyaları sınansın: makinedeki gerçek beyin klasörü (veri\beyin) bu testlere girmesin.
const emptyRoot = mkdtempSync(join(tmpdir(), "ws-kok-"));
beforeAll(() => vi.stubEnv("WORKSPACE_ROOT", emptyRoot));
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(emptyRoot, { recursive: true, force: true });
});

describe("beyin klasörü", () => {
  it("istem yükleyici kuralları beyin klasöründen okur; beyin yoksa depodaki tohuma düşer", () => {
    const root = mkdtempSync(join(tmpdir(), "ws-beyin-"));
    try {
      const worker = terminalRoleList()[0]!;
      expect(ruleFolder(root)).toBe(resolve(import.meta.dirname, "../../../../packages/prompts"));
      expect(rolePrompt(worker, root)).toContain(
        "A task stays with one agent from start to finish",
      );

      const rules = join(root, "veri", "beyin", "kurallar");
      mkdirSync(join(rules, "ekip"), { recursive: true });
      mkdirSync(join(rules, "is-turleri"), { recursive: true });
      writeFileSync(join(rules, "ekip", "ortak.md"), "BEYIN-ORTAK profil: {{profil}}");
      writeFileSync(join(rules, "ekip", `${worker.prompt}.md`), "BEYIN-ROL türler: {{isTurleri}}");
      expect(ruleFolder(root)).toBe(rules);
      const text = rolePrompt(worker, root);
      expect(text).toContain("BEYIN-ORTAK");
      expect(text).toContain("BEYIN-ROL");
      expect(text).toContain(join(rules, "is-turleri"));
      expect(text).not.toContain("A task stays with one agent from start to finish");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("terminal sunucusu", () => {
  it("yalnızca Workspace arayüzünün kökenini kabul eder", () => {
    expect(allowedOrigin("http://127.0.0.1:4100", 4100)).toBe(true);
    expect(allowedOrigin("http://localhost:4100", 4100)).toBe(true);
    expect(allowedOrigin("http://127.0.0.1:3000", 4100)).toBe(false);
    expect(allowedOrigin("https://kotu.example", 4100)).toBe(false);
    expect(allowedOrigin("http://127.0.0.1.kotu.example:4100", 4100)).toBe(false);
    expect(allowedOrigin(undefined, 4100)).toBe(false);
    expect(allowedOrigin("null", 4100)).toBe(false);
    // tailnet üzerinden HTTPS: yalnızca bu bilgisayarın tailnet adı
    const ts = "home-pc-1.tail0000.ts.net";
    expect(allowedOrigin(`https://${ts}`, 4100, ts)).toBe(true);
    expect(allowedOrigin(`https://${ts}`, 4100, null)).toBe(false);
    expect(allowedOrigin(`http://${ts}`, 4100, ts)).toBe(false);
    expect(allowedOrigin("https://baska-pc.tail0000.ts.net", 4100, ts)).toBe(false);
    expect(allowedOrigin(`https://${ts}:8443`, 4100, ts)).toBe(false);
  });

  it("istemci iletilerini doğrular", () => {
    expect(parseClientMessage('{"t":"i","d":"a"}')).toEqual({ t: "i", d: "a" });
    expect(parseClientMessage('{"t":"r","c":80,"r":24}')).toEqual({ t: "r", c: 80, r: 24 });
    expect(parseClientMessage('{"t":"yeni"}')).toEqual({ t: "yeni", kaynak: "kullanici" });
    expect(parseClientMessage('{"t":"yeni","kaynak":"ekip_sifirla"}')).toEqual({
      t: "yeni",
      kaynak: "ekip_sifirla",
    });
    // arayüzden gelen başka kaynak adı sistem yenilemesi sayılmaz
    expect(parseClientMessage('{"t":"yeni","kaynak":"gunluk"}')).toEqual({
      t: "yeni",
      kaynak: "kullanici",
    });
    expect(parseClientMessage('{"t":"i","d":5}')).toBeNull();
    expect(parseClientMessage("bozuk")).toBeNull();
  });

  it("her rolün terminal yolunu tanır", () => {
    for (const r of teamRoleList()) expect(terminalRoleFromUrl(`/terminal/${r.id}`)).toBe(r.id);
    expect(terminalRoleFromUrl("/terminal/../x")).toBeUndefined();
    expect(terminalRoleFromUrl(undefined)).toBeUndefined();
  });
});

describe("rol terminali", () => {
  const role = teamRoleList()[0]!;
  const files = { prompt: "p.md", settings: "s.json" };

  it("ilk açılışta oturum kimliği verir, sonra sürdürür", () => {
    const fresh = claudeArgs(role, files, { id: "abc", resume: false });
    expect(fresh).toEqual(expect.arrayContaining(["--name", role.id, "--session-id", "abc"]));
    expect(fresh).not.toContain("--resume");
    const resumed = claudeArgs(role, files, { id: "abc", resume: true });
    expect(resumed).toEqual(expect.arrayContaining(["--resume", "abc", "--strict-mcp-config"]));
    expect(resumed).not.toContain("--session-id");
  });

  it("deneme yığınında oturum adı önekli (canlı ekiple karışmaz)", () => {
    const old = process.env.WORKSPACE_SESSION_PREFIX;
    process.env.WORKSPACE_SESSION_PREFIX = "deneme-";
    try {
      const args = claudeArgs(role, files, { id: "abc", resume: false });
      expect(args[args.indexOf("--name") + 1]).toBe(`deneme-${role.id}`);
    } finally {
      if (old === undefined) delete process.env.WORKSPACE_SESSION_PREFIX;
      else process.env.WORKSPACE_SESSION_PREFIX = old;
    }
  });

  it("izin kipi: yeni kurulumda default, auto yalnızca .env ile; bypassPermissions hiç seçilmez", () => {
    const mode = (r: typeof role, env: Record<string, string | undefined>) =>
      permissionModeFor(r, env);
    const limited = { ...role, noAutoMode: { allowedTools: ["Read"] } };
    expect(mode(role, {})).toBe("default");
    expect(mode(role, { WORKSPACE_PERMISSION_MODE: "bypassPermissions" })).toBe("default");
    expect(mode(role, { WORKSPACE_PERMISSION_MODE: "auto" })).toBe("auto");
    expect(mode(role, { WORKSPACE_PERMISSION_MODE: "acceptEdits" })).toBe("acceptEdits");
    expect(mode(limited, { WORKSPACE_PERMISSION_MODE: "auto" })).toBe("acceptEdits");
    expect(mode(limited, {})).toBe("default");
    const args = claudeArgs(role, files, { id: "abc", resume: false });
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("default");
  });

  it("her rolde Claude in Chrome açık, MCP sınırı korunur", () => {
    for (const r of teamRoleList())
      for (const resume of [false, true]) {
        const args = claudeArgs(r, files, { id: "abc", resume });
        expect(args).toContain("--chrome");
        expect(args).toContain("--strict-mcp-config");
        expect(args).not.toContain("--no-chrome");
      }
  });

  it("izin listesindeki kullanıcı MCP sunucuları --mcp-config ile verilir, gerisi yüklenmez", () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-mcp-"));
    try {
      const data = join(dir, "data");
      mkdirSync(join(data, "config"), { recursive: true });
      const user = join(dir, ".claude.json");
      const higgs = { type: "http", url: "https://mcp.higgsfield.ai/mcp" };
      writeFileSync(
        user,
        JSON.stringify({ mcpServers: { higgsfield: higgs, recraft: { type: "http", url: "x" } } }),
      );
      // liste yok → sunucu yok
      expect(teamMcpServers(data, user)).toEqual({});
      // BOM'lu liste, bilinmeyen ad atlanır, listede olmayan (recraft) gelmez
      writeFileSync(join(data, "config", "team-mcp.json"), '﻿{"servers":["higgsfield","yok"]}');
      const servers = teamMcpServers(data, user);
      expect(servers).toEqual({ higgsfield: higgs });
      // bozuk liste → sunucu yok
      writeFileSync(join(data, "config", "team-mcp.json"), "bozuk");
      expect(teamMcpServers(data, user)).toEqual({});

      const state = join(dir, "ekip");
      mkdirSync(state);
      const plain = writeRoleFiles(state, role);
      expect(plain.mcp).toBeUndefined();
      expect(claudeArgs(role, plain, { id: "abc", resume: false })).not.toContain("--mcp-config");
      const withMcp = writeRoleFiles(state, role, { mcpServers: servers });
      expect(JSON.parse(readFileSync(withMcp.mcp!, "utf8"))).toEqual({
        mcpServers: { higgsfield: higgs },
      });
      const args = claudeArgs(role, withMcp, { id: "abc", resume: true });
      expect(args[args.indexOf("--mcp-config") + 1]).toBe(withMcp.mcp);
      expect(args).toContain("--strict-mcp-config");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("ekip terminali izin listesini veri klasörünün config'inden okur", () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-mcp-team-"));
    try {
      mkdirSync(join(dir, "config"), { recursive: true });
      writeFileSync(join(dir, "config", "team-mcp.json"), '{"servers":["higgsfield"]}');
      const user = join(dir, "user.json");
      writeFileSync(
        user,
        JSON.stringify({ mcpServers: { higgsfield: { type: "http", url: "u" } } }),
      );
      const silent = { info() {}, warn() {}, error() {}, debug() {} } as never;
      const team = new TeamTerminals(dir, dir, silent);
      team.mcpUserConfig = user;
      const files = team.writeRoleFiles(terminalRoleList()[0]!);
      expect(Object.keys(JSON.parse(readFileSync(files.mcp!, "utf8")).mcpServers)).toEqual([
        "higgsfield",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rol ayarı hazır izinleri taşır: kök içinde düzenleme, yerel git; push ve silme sorulur", () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-izin-"));
    try {
      vi.stubEnv("WORKSPACE_ROOT", "C:\\Mensyn");
      for (const sessionHook of [false, true]) {
        const files = writeRoleFiles(dir, terminalRoleList()[0]!, { sessionHook });
        const allow: string[] = JSON.parse(readFileSync(files.settings, "utf8")).permissions.allow;
        expect(allow).toContain("Edit(//c/Mensyn/**)");
        expect(allow).toContain("Bash(git commit:*)");
        expect(allow.join(" ")).not.toMatch(/git push|rm\b|Remove-Item/);
      }
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("kurulumda güven onayı verildiyse açılışta kökün Claude Code güvenini yazar, yoksa dokunmaz", () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-guven-"));
    const silent = { info() {}, warn() {}, error() {}, debug() {} } as never;
    try {
      const config = join(dir, ".claude.json");
      writeFileSync(config, JSON.stringify({ numStartups: 3, projects: {} }));
      vi.stubEnv("CLAUDE_CONFIG_DIR", dir);
      vi.stubEnv("WORKSPACE_CLAUDE_TRUST", "");
      new TeamTerminals(dir, dir, silent);
      expect(JSON.parse(readFileSync(config, "utf8")).projects).toEqual({});

      vi.stubEnv("WORKSPACE_CLAUDE_TRUST", "1");
      const team = new TeamTerminals(dir, dir, silent);
      const key = dir.replace(/\\/g, "/");
      expect(JSON.parse(readFileSync(config, "utf8"))).toEqual({
        numStartups: 3,
        projects: { [key]: { hasTrustDialogAccepted: true } },
      });
      // terminallerin cwd'si güvenilen yazım
      expect(team.workspaceRoot.replace(/\\/g, "/")).toBe(key);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("API anahtarını ve iç içe Claude Code işaretlerini aktarmaz", () => {
    const env = terminalEnv({
      PATH: "C:/bin",
      ANTHROPIC_API_KEY: "x",
      CLAUDECODE: "1",
      CLAUDE_CODE_ENTRYPOINT: "sdk",
      HOME: "h",
      NO_COLOR: "1",
      COLOR: "0",
    });
    expect(env.NO_COLOR).toBeUndefined();
    expect(env.COLOR).toBeUndefined();
    expect(env.COLORTERM).toBe("truecolor");
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDECODE).toBeUndefined();
    expect(env.CLAUDE_CODE_ENTRYPOINT).toBeUndefined();
    expect(env.HOME).toBe("h");
    expect(env.PATH).toMatch(/packages[\\/]cad[\\/]bin/);
  });

  it("paylaşılan claude.exe kendini güncellemez (terminal, koordinatör, ön cevap)", () => {
    expect(terminalEnv({ PATH: "C:/bin" }).DISABLE_AUTOUPDATER).toBe("1");
    for (const r of teamRoleList())
      expect(agentEnv(r.id, { PATH: "C:/bin" }).DISABLE_AUTOUPDATER).toBe("1");
  });

  it("her rol sürecine rol kimliğini ve calisma komutunu verir", () => {
    for (const r of teamRoleList()) {
      const env = agentEnv(r.id, { PATH: "C:/bin", WORKSPACE_ROLE: "baska" });
      expect(env.WORKSPACE_ROLE).toBe(r.id);
      const bin = env.PATH!.split(delimiter).find((d) => /apps[\\/]coordinator[\\/]bin$/.test(d));
      expect(bin).toBeDefined();
      const file = process.platform === "win32" ? "calisma.cmd" : "calisma";
      expect(existsSync(join(bin!, file))).toBe(true);
    }
  });

  it("çalışan terminali otomatik hafızayı yüklemez; koordinatör yükler", () => {
    expect(workerEnv("calisan3", { PATH: "C:/bin" }).CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe("1");
    expect(
      workerEnv("koordinator", { PATH: "C:/bin" }).CLAUDE_CODE_DISABLE_AUTO_MEMORY,
    ).toBeUndefined();
    expect(
      agentEnv("calisan3", { PATH: "C:/bin" }).CLAUDE_CODE_DISABLE_AUTO_MEMORY,
    ).toBeUndefined();
  });

  it("her rolün istemi ortak kuralları ve sahiplik kuralını içerir", () => {
    for (const r of teamRoleList()) {
      const text = rolePrompt(r);
      expect(text).toContain("@koordinator");
      expect(text).toContain("A task stays with one agent from start to finish");
      // Bölme istisnası (2026-10-19): parça sahibi alanında kalır, paslaşmaz.
      expect(text).toContain("a large code task may be split");
      // Hız kuralları (ortak.md) her role gider.
      expect(text).toContain("in parallel in the same turn");
      expect(text).toContain("There is no time budget");
      // Kullanım raporu (2026-10-18): yardımcı modeli ve bağlam sınırı her role gider.
      expect(text).toContain("each subagent (visuals, code, scanning, reading, research) `sonnet`");
      expect(text).toContain("150k tokens");
      // Bağlam ölçümü (2026-11-03): geniş arama Explore yardımcısına, uzun çıktı dosyaya.
      expect(text).toContain("**Protect the context:**");
      expect(text).toContain('`subagent_type: "Explore"`');
      // Skill kullanımı (2026-10-19): faydalıysa kullan, şart değil.
      expect(text).not.toContain("{{");
    }
    const coordinator = rolePrompt(teamRoleList().find((r) => r.id === "koordinator")!);
    expect(coordinator).toContain("give the whole task to a single agent");
    expect(coordinator).toContain("Independent tasks");
    // Bölme ayrıntısı yalnız gerektiğinde okunan coordination.md'de.
    expect(coordinator).toContain("coordination.md");
    const ko = readFileSync(join(taskTypesFolder(), "coordination.md"), "utf8");
    expect(ko).toContain("2–3 agents at once");
    expect(ko).toContain("Visual work is not split");
  });

  it("çalışan istemi iş türü klasörünü gösterir; her iş türü dosyası orada", () => {
    const text = rolePrompt(terminalRoleList()[0]!);
    expect(text).toContain("## Your role: general agent");
    expect(text).toContain(taskTypesFolder());
    for (const f of ["code.md", "design.md", "electronics.md", "research.md", "document.md"]) {
      expect(text).toContain(f);
      expect(existsSync(join(taskTypesFolder(), f))).toBe(true);
    }
    const design = readFileSync(join(taskTypesFolder(), "design.md"), "utf8");
    expect(design).toContain("`cad run");
    expect(readFileSync(join(taskTypesFolder(), "electronics.md"), "utf8")).toContain("`eda erc");
    expect(readFileSync(join(taskTypesFolder(), "research.md"), "utf8")).toContain(
      "total including shipping",
    );
  });

  it("çalışanlar Opus ile, Mochi Fable 5.2 ile açılır ve istemi terminal argümanına gider", () => {
    for (const r of terminalRoleList()) {
      const args = claudeArgs(r, files, { id: "abc", resume: false });
      expect(args[args.indexOf("--model") + 1]).toBe(
        r.id === "calisan6" ? "claude-fable-5-2" : "claude-opus-5-5",
      );
      expect(args[args.indexOf("--name") + 1]).toBe(r.id);
      expect(args[args.indexOf("--append-system-prompt-file") + 1]).toBe(files.prompt);
    }
    expect(terminalRoleList().map((r) => r.id)).toEqual([
      "calisan1",
      "calisan2",
      "calisan3",
      "calisan4",
      "calisan5",
      "calisan6",
    ]);
  });
});

describe("terminal cevap filtresi", () => {
  it("otomatik terminal cevaplarını atar, tuşları ve metni korur", () => {
    expect(stripTerminalReplies("\x1b[?1;2c\x1b[>0;276;0c")).toBe("");
    expect(stripTerminalReplies("\x1b[12;40R")).toBe("");
    expect(stripTerminalReplies("\x1b[?2026;2$y")).toBe("");
    expect(stripTerminalReplies("\x1bP>|xterm.js(5.5.0)\x1b\\")).toBe("");
    expect(stripTerminalReplies("\x1b]11;rgb:1f1f/1e1e/1d1d\x07")).toBe("");
    expect(stripTerminalReplies("merhaba\r")).toBe("merhaba\r");
    expect(stripTerminalReplies("\x1b[A\x1b[I\x1b[O\x1b[15~\x03")).toBe(
      "\x1b[A\x1b[I\x1b[O\x1b[15~\x03",
    );
  });
});

describe("terminal boyutu", () => {
  it("bağlı pencerelerin en küçüğünü kullanır, pencere yoksa öncekini korur", () => {
    const fallback = { cols: 120, rows: 32 };
    expect(effectiveSize([], fallback)).toEqual(fallback);
    expect(
      effectiveSize(
        [
          { cols: 200, rows: 50 },
          { cols: 90, rows: 60 },
        ],
        fallback,
      ),
    ).toEqual({ cols: 90, rows: 50 });
    expect(effectiveSize([{ cols: 3, rows: 1 }], fallback)).toEqual({ cols: 20, rows: 5 });
  });

  it("en son boyut bildiren pencere varsa onun boyutunu kullanır", () => {
    const fallback = { cols: 120, rows: 32 };
    const sizes = [
      { cols: 80, rows: 20 },
      { cols: 200, rows: 60 },
    ];
    expect(effectiveSize(sizes, fallback, { cols: 200, rows: 60 })).toEqual({
      cols: 200,
      rows: 60,
    });
    expect(effectiveSize(sizes, fallback, null)).toEqual({ cols: 80, rows: 20 });
  });
});

describe("klasör güveni", () => {
  it("güvenilen yazımı bulur, yoksa yolu olduğu gibi bırakır", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const { trustedSpelling } = await import("./terminals");
    const dir = mkdtempSync(join(tmpdir(), "guven-"));
    const cfg = join(dir, "c.json");
    writeFileSync(
      cfg,
      JSON.stringify({
        projects: { "C:/workspace": { hasTrustDialogAccepted: true }, "D:/x": {} },
      }),
    );
    expect(trustedSpelling("C:\\Workspace", cfg)).toBe("C:/workspace");
    expect(trustedSpelling("D:\\x", cfg)).toBe("D:\\x");
    expect(trustedSpelling("C:\\Workspace", join(dir, "yok.json"))).toBe("C:\\Workspace");
  });
});

describe("parseSohbetMessage", () => {
  it("yeni_oturum iletisi tanınır", () => {
    expect(parseChatMessage(JSON.stringify({ t: "yeni_oturum" }))).toEqual({ t: "yeni_oturum" });
  });
  it("geçerli istemci iletilerini ayrıştırır, geçersiz ekleri atar", () => {
    expect(
      parseChatMessage(
        JSON.stringify({
          t: "gonder",
          text: "selam",
          attachments: [
            { name: "a.png", path: "x/a.png", size: 3, mime: "image/png" },
            { name: 1 },
          ],
        }),
      ),
    ).toEqual({
      t: "gonder",
      text: "selam",
      attachments: [{ name: "a.png", path: "x/a.png", size: 3, mime: "image/png" }],
    });
    expect(parseChatMessage('{"t":"izin_cevap","id":"i1","permission":false}')).toEqual({
      t: "izin_cevap",
      id: "i1",
      permission: false,
    });
    expect(parseChatMessage('{"t":"durdur"}')).toEqual({ t: "durdur" });
    expect(parseChatMessage('{"t":"izin_cevap","id":"i1","permission":"evet"}')).toBeNull();
    expect(parseChatMessage("bozuk")).toBeNull();
  });
});

describe.skipIf(process.platform !== "win32")("çekirdek kilidi (kullanıcı kurulumu)", () => {
  it("system → core\vX düzeninde rol ayarına kanca + izin listesi yazılır; kanca çekirdeğe yazmayı reddeder", () => {
    const root = mkdtempSync(join(tmpdir(), "ws-kilit-"));
    try {
      const shared = resolve(__dirname, "..", "..", "..", "..", "packages", "shared", "src");
      mkdirSync(join(root, "core"), { recursive: true });
      // Sürüm klasörüne shared paketinin .mjs dosyaları kopyalanır: kanca betiği gerçekten çalışsın.
      const v = join(root, "core", "v0.1.0");
      cpSync(shared, join(v, "packages", "shared", "src"), {
        recursive: true,
        filter: (f) => !/\.(ts|mts)$/.test(f),
      });
      symlinkSync(v, join(root, "system"), "junction");
      const lock = coreLockSettings(root);
      expect(lock.hook?.matcher).toBe("Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell");
      expect(lock.hook?.hooks[0]!.command).toContain(
        "/system/packages/shared/src/core-lock-hook.mjs",
      );
      expect(lock.deny.some((r) => r.startsWith("Edit(") && r.endsWith("/core/**)"))).toBe(true);

      vi.stubEnv("WORKSPACE_ROOT", root);
      const state = mkdtempSync(join(tmpdir(), "ws-kilit-durum-"));
      const role = teamRoleList()[0]!;
      for (const sessionHook of [false, true]) {
        const files = writeRoleFiles(state, role, { sessionHook });
        const setting = JSON.parse(readFileSync(files.settings, "utf8"));
        expect(setting.permissions.deny).toEqual(lock.deny);
        expect(setting.hooks.PreToolUse[0]).toEqual(lock.hook);
      }
      vi.stubEnv("WORKSPACE_ROOT", emptyRoot);
      rmSync(state, { recursive: true, force: true });

      // Kancanın kendisi: Claude Code girdisiyle çalıştırılır.
      const run = (input: unknown) =>
        spawnSync(
          process.execPath,
          [join(root, "system", "packages", "shared", "src", "core-lock-hook.mjs"), root],
          {
            input: JSON.stringify(input),
            encoding: "utf8",
            windowsHide: true,
          },
        );
      const denied = run({
        tool_name: "Edit",
        tool_input: { file_path: join(root, "system", "x.ts") },
        cwd: root,
      });
      expect(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision).toBe("deny");
      const ok = run({
        tool_name: "Write",
        tool_input: { file_path: join(root, "extensions", "overrides", "x.md") },
        cwd: root,
      });
      expect(ok.stdout).toBe("");
      expect(ok.status).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("geliştirici kurulumunda kilit yok", () => {
    expect(coreLockSettings(emptyRoot)).toEqual({ hook: null, deny: [] });
  });
});
