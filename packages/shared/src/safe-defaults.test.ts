import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import {
  pinSecurityDefaults,
  remoteAccessEnabled,
  teamPermissionMode,
  updateCheckEnabled,
} from "./safe-defaults.mjs";
import { remoteAccess } from "./tailnet";

const repo = resolve(import.meta.dirname, "..", "..", "..");
const dir = () => mkdtempSync(join(tmpdir(), "guvenli-varsayilan-"));
const read = (p: string) => parseEnv(readFileSync(p, "utf8"));

describe("güvenli varsayılanlar", () => {
  it("anahtar yoksa uzak erişim kapalı, izin kipi default; bypassPermissions seçilemez", () => {
    expect(remoteAccessEnabled({})).toBe(false);
    expect(remoteAccessEnabled({ WORKSPACE_REMOTE_ACCESS: "off" })).toBe(false);
    expect(remoteAccessEnabled({ WORKSPACE_REMOTE_ACCESS: "on" })).toBe(true);
    expect(teamPermissionMode({})).toBe("default");
    expect(teamPermissionMode({ WORKSPACE_PERMISSION_MODE: "bypassPermissions" })).toBe("default");
    expect(teamPermissionMode({ WORKSPACE_PERMISSION_MODE: "auto" })).toBe("auto");
  });

  it("güncelleme denetimi varsayılan açık, yalnız açıkça kapatılınca kapalı", () => {
    expect(updateCheckEnabled({})).toBe(true);
    expect(updateCheckEnabled({ WORKSPACE_UPDATE_CHECK: "on" })).toBe(true);
    expect(updateCheckEnabled({ WORKSPACE_UPDATE_CHECK: "off" })).toBe(false);
    expect(updateCheckEnabled({ WORKSPACE_UPDATE_CHECK: " OFF " })).toBe(false);
  });

  it("yeni kurulum: kurulum betiğinin .env.example'dan yazdığı .env kapalı başlar", () => {
    const d = dir();
    const env = join(d, ".env");
    // install.ps1 ile aynı: .env.example kopyalanır, yollar kurulum köküne çevrilir.
    const example = readFileSync(join(repo, ".env.example"), "utf8");
    writeFileSync(env, example.replaceAll("C:\\Workspace", d));
    expect(pinSecurityDefaults(env)).toEqual({});
    const values = read(env);
    expect(remoteAccessEnabled(values)).toBe(false);
    expect(teamPermissionMode(values)).toBe("default");
    // Uzak erişim kapalıyken tailnet bilgisi verilmez: sahibin hesabıyla gelen istek de reddedilir.
    const tailnet = remoteAccessEnabled(values)
      ? { host: "pc.tail1.ts.net", sahip: "a@b.c" }
      : null;
    expect(remoteAccess({ host: "pc.tail1.ts.net", login: "a@b.c", tailnet, izinli: [] })).toBe(
      "red",
    );
    expect(remoteAccess({ host: "127.0.0.1:4100", tailnet })).toBe("yerel");
  });

  it("yeni kurulum: elle yazılmış, anahtarsız .env de güvenli değerlerle tamamlanır", () => {
    const d = dir();
    const env = join(d, ".env");
    writeFileSync(env, `DB_PATH=${join(d, "yok.db")}\nWEB_PORT=4100`);
    expect(pinSecurityDefaults(env)).toEqual({
      WORKSPACE_REMOTE_ACCESS: "off",
      WORKSPACE_PERMISSION_MODE: "default",
    });
    const values = read(env);
    expect(values.WEB_PORT).toBe("4100");
    expect(values.WORKSPACE_REMOTE_ACCESS).toBe("off");
  });

  it("var olan kurulum (veritabanı var, anahtar yok): bugünkü davranış aynen sabitlenir", () => {
    const d = dir();
    const env = join(d, ".env");
    const db = join(d, "workspace.db");
    writeFileSync(db, "");
    const before = `\uFEFFDB_PATH=${db}\r\nWEB_PORT=4100\r\nGEMINI_API_KEY=gizli\r\n`;
    writeFileSync(env, before);
    expect(pinSecurityDefaults(env)).toEqual({
      WORKSPACE_REMOTE_ACCESS: "on",
      WORKSPACE_PERMISSION_MODE: "auto",
    });
    const after = readFileSync(env, "utf8");
    // Var olan satırlara dokunulmaz, yalnızca sona eklenir.
    expect(after.startsWith(before)).toBe(true);
    const values = parseEnv(after.slice(1));
    expect(remoteAccessEnabled(values)).toBe(true);
    expect(teamPermissionMode(values)).toBe("auto");
    // İkinci çalıştırma bir şey değiştirmez.
    expect(pinSecurityDefaults(env)).toEqual({});
    expect(readFileSync(env, "utf8")).toBe(after);
  });

  it("açıkça yazılmış değer korunur, yalnızca eksik anahtar eklenir; .env yoksa dokunulmaz", () => {
    const d = dir();
    const env = join(d, ".env");
    const db = join(d, "workspace.db");
    writeFileSync(db, "");
    writeFileSync(env, `DB_PATH=${db}\nWORKSPACE_REMOTE_ACCESS=off\n`);
    expect(pinSecurityDefaults(env)).toEqual({ WORKSPACE_PERMISSION_MODE: "auto" });
    expect(read(env).WORKSPACE_REMOTE_ACCESS).toBe("off");
    expect(pinSecurityDefaults(join(d, "yok", ".env"))).toEqual({});
  });

  it("sunucular yalnızca 127.0.0.1'i dinler (web başlatıcı, koordinatör ws, terminal sunucusu)", () => {
    const src = (p: string) => readFileSync(join(repo, p), "utf8");
    expect(src("apps/web/scripts/calistir.mjs")).toMatch(/"-H",\s*"127\.0\.0\.1"/);
    expect(src("apps/coordinator/src/team/server.ts")).toMatch(
      /new WebSocketServer\(\{\s*host: "127\.0\.0\.1"/,
    );
    expect(src("apps/coordinator/src/team/terminal-server.ts")).toMatch(
      /new WebSocketServer\(\{\s*host: "127\.0\.0\.1"/,
    );
  });
});
