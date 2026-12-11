import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  claudeConfigFile,
  grantTrust,
  recordConsent,
  trustConsent,
  trustKey,
  trustStatus,
} from "./claude-trust.mjs";

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "claude-guven-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));

describe("Claude Code klasör güveni", () => {
  it("anahtar Claude Code'un yazımıyla: ileri bölü, sonda bölü yok, harf büyüklüğü korunur", () => {
    expect(trustKey("C:\\Mensyn\\")).toBe("C:/Mensyn");
    expect(trustKey("C:\\Workspace\\projects\\a")).toBe("C:/Workspace/projects/a");
    expect(trustKey("C:\\")).toBe("C:/");
    expect(claudeConfigFile({ CLAUDE_CONFIG_DIR: "D:\\cfg" })).toBe(
      join("D:\\cfg", ".claude.json"),
    );
  });

  it("üst klasörün güveni alt klasörü kapsar; başka yazım (küçük harf, ters bölü) kapsamaz", () => {
    const d = temp();
    const file = join(d, ".claude.json");
    writeFileSync(
      file,
      JSON.stringify({ projects: { "C:/Mensyn": { hasTrustDialogAccepted: true } } }),
    );
    expect(
      trustStatus("C:\\Mensyn\\.worktrees\\calisan1\\x", { configFile: file, env: {} }),
    ).toMatchObject({
      trusted: true,
      trustedBy: "C:/Mensyn",
    });
    expect(trustStatus("c:\\mensyn", { configFile: file, env: {} }).trusted).toBe(false);
    writeFileSync(
      file,
      JSON.stringify({ projects: { "C:\\Mensyn": { hasTrustDialogAccepted: true } } }),
    );
    expect(trustStatus("C:\\Mensyn", { configFile: file, env: {} }).trusted).toBe(false);
    writeFileSync(
      file,
      JSON.stringify({ projects: { "C:/Mensyn": { hasTrustDialogAccepted: false } } }),
    );
    expect(trustStatus("C:\\Mensyn", { configFile: file, env: {} }).trusted).toBe(false);
  });

  it("durum: dosya yoksa güvenilmez ama okunabilir; bozuksa readable=false; onay .env anahtarından", () => {
    const d = temp();
    expect(trustStatus("C:\\Mensyn", { configFile: join(d, "yok.json"), env: {} })).toMatchObject({
      trusted: false,
      readable: true,
      consent: false,
      key: "C:/Mensyn",
    });
    writeFileSync(join(d, "bozuk.json"), "{bozuk");
    expect(trustStatus("C:\\Mensyn", { configFile: join(d, "bozuk.json"), env: {} }).readable).toBe(
      false,
    );
    expect(trustConsent({ WORKSPACE_CLAUDE_TRUST: "1" })).toBe(true);
    expect(trustConsent({ WORKSPACE_CLAUDE_TRUST: "0" })).toBe(false);
  });

  it("güven yazar: diğer anahtarlar ve projenin eski alanları kalır, ilk seferde yedek alınır, tekrarında dokunmaz", () => {
    const d = temp();
    const file = join(d, ".claude.json");
    const before = {
      numStartups: 7,
      oauthAccount: { emailAddress: "x" },
      mcpServers: { a: { type: "http", url: "u" } },
      projects: {
        "C:/Mensyn": { allowedTools: ["Read"], lastCost: 1 },
        "D:/Other": { hasTrustDialogAccepted: true },
      },
    };
    writeFileSync(file, JSON.stringify(before));
    const r = grantTrust("C:\\Mensyn", { configFile: file });
    expect(r).toMatchObject({ changed: true, key: "C:/Mensyn", backup: `${file}.mensyn-backup` });
    const after = read(file);
    expect(after.projects["C:/Mensyn"]).toEqual({
      allowedTools: ["Read"],
      lastCost: 1,
      hasTrustDialogAccepted: true,
    });
    expect(after.projects["D:/Other"]).toEqual({ hasTrustDialogAccepted: true });
    expect({ ...after, projects: undefined }).toEqual({ ...before, projects: undefined });
    expect(read(`${file}.mensyn-backup`)).toEqual(before);
    expect(readdirTmp(d)).toEqual([]);

    const mtime = statSync(file).mtimeMs;
    expect(grantTrust("C:\\Mensyn\\", { configFile: file }).changed).toBe(false);
    // alt klasör zaten üstten güvenilir: yeni anahtar yazılmaz
    expect(grantTrust("C:\\Mensyn\\.worktrees\\calisan2", { configFile: file }).changed).toBe(
      false,
    );
    expect(statSync(file).mtimeMs).toBe(mtime);
  });

  it("dosya yoksa yeni dosya yazar (yedek yok); bozuk dosyanın üstüne yazmaz", () => {
    const d = temp();
    const file = join(d, ".claude.json");
    expect(grantTrust("C:\\Mensyn", { configFile: file })).toMatchObject({
      changed: true,
      backup: null,
    });
    expect(read(file)).toEqual({ projects: { "C:/Mensyn": { hasTrustDialogAccepted: true } } });
    writeFileSync(file, "{bozuk");
    expect(() => grantTrust("C:\\Mensyn", { configFile: file })).toThrow();
    expect(readFileSync(file, "utf8")).toBe("{bozuk");
  });

  it("onayı .env'e bir kez kaydeder", () => {
    const d = temp();
    const env = join(d, ".env");
    writeFileSync(env, "WEB_PORT=4100");
    expect(recordConsent(env)).toBe(true);
    expect(recordConsent(env)).toBe(false);
    const text = readFileSync(env, "utf8");
    expect(text.match(/^WORKSPACE_CLAUDE_TRUST=1$/gm)).toHaveLength(1);
    expect(text.startsWith("WEB_PORT=4100\n")).toBe(true);
    expect(existsSync(env)).toBe(true);
  });
});

function readdirTmp(d: string): string[] {
  return readdirSync(d).filter((f) => f.endsWith(".tmp"));
}
