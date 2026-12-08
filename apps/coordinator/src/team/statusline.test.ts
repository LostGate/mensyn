// Canlı bağlam (2026-12-06): ekip terminalinin statusline komutu Claude Code'un stdin JSON'undaki
// `context_window` verisini rol dosyasına yazar, ekrana bir şey yazmaz; kullanıcının kendi statusline
// komutu varsa girdi ona aktarılır. Rol ayar dosyası komutu taşır (uçtan uca bağlantı).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { teamRoleList } from "@workspace/shared";
import {
  STATUSLINE_HOOK,
  liveContext,
  readStatusline,
  statuslineCommand,
  statuslineFile,
  userStatusLine,
} from "./statusline";
import { writeRoleFiles } from "./terminals";

const tmp = mkdtempSync(join(tmpdir(), "ws-statusline-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

// Claude Code 2.1.334'ün gerçek girdisinden kısaltılmış örnek (ilk istekten sonra).
const input = (usage: object | null, sid = "s-1") =>
  JSON.stringify({
    session_id: sid,
    model: { id: "claude-haiku-5-5", display_name: "Haiku 5.5" },
    version: "2.1.334",
    context_window: {
      total_input_tokens: 44624,
      total_output_tokens: 4,
      context_window_size: 1_000_000,
      current_usage: usage,
      used_percentage: usage ? 4 : null,
      remaining_percentage: usage ? 96 : null,
    },
  });

const USAGE = {
  input_tokens: 2,
  output_tokens: 4,
  cache_creation_input_tokens: 44_622,
  cache_read_input_tokens: 0,
};

describe("statusline komutu", () => {
  const hook = join(tmp, "statusline-hook.mjs");
  writeFileSync(hook, STATUSLINE_HOOK);
  const run = (stdin: string, file: string, forward?: string) =>
    execFileSync(process.execPath, [hook, file, ...(forward ? [forward] : [])], {
      input: stdin,
      encoding: "utf8",
      windowsHide: true,
    });

  it("canlı toplamı ve pencereyi yazar; ekrana bir şey yazmaz", () => {
    const file = join(tmp, "a.json");
    expect(run(input(USAGE), file)).toBe("");
    const j = JSON.parse(readFileSync(file, "utf8"));
    expect(j).toMatchObject({
      sessionId: "s-1",
      total: 44_624,
      window: 1_000_000,
      model: "claude-haiku-5-5",
    });
    expect(Date.parse(j.time)).not.toBeNaN();
    expect(readStatusline(file)).toMatchObject({ total: 44_624, window: 1_000_000 });
  });

  it("ilk istekten önce (current_usage null) ve bozuk girdide dosya yazılmaz", () => {
    const file = join(tmp, "b.json");
    run(input(null), file);
    run("bozuk", file);
    expect(existsSync(file)).toBe(false);
  });

  it("değer değişmediyse dosya yeniden yazılmaz", () => {
    const file = join(tmp, "c.json");
    run(input(USAGE), file);
    const first = readFileSync(file, "utf8");
    run(input(USAGE), file);
    expect(readFileSync(file, "utf8")).toBe(first);
  });

  it("kullanıcının statusline komutu varsa girdi ona gider, çıktısı yazılır", () => {
    const file = join(tmp, "d.json");
    const own = join(tmp, "own.cjs");
    writeFileSync(
      own,
      `let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write("KENDI:"+JSON.parse(s).session_id))`,
    );
    const command = `"${process.execPath}" "${own}"`;
    expect(run(input(USAGE), file, Buffer.from(command).toString("base64"))).toBe("KENDI:s-1");
    expect(existsSync(file)).toBe(true);
  });

  it("komut: düğüm, kanca dosyası, rol dosyası; kullanıcı komutu base64", () => {
    const c = statuslineCommand("C:\\ekip", "calisan2", "echo hi");
    expect(c).toContain("C:/ekip/statusline-hook.mjs");
    expect(c).toContain("C:/ekip/statusline-calisan2.json");
    expect(c.endsWith(Buffer.from("echo hi").toString("base64"))).toBe(true);
    expect(
      statuslineCommand("C:\\ekip", "calisan2", null).endsWith('statusline-calisan2.json"'),
    ).toBe(true);
  });

  it("kullanıcının statusline'ı ~/.claude/settings.json'dan okunur", () => {
    const home = join(tmp, "home");
    mkdirSync(join(home, ".claude"), { recursive: true });
    expect(userStatusLine(home)).toBeNull();
    writeFileSync(
      join(home, ".claude", "settings.json"),
      JSON.stringify({ statusLine: { type: "command", command: "ccline" } }),
    );
    expect(userStatusLine(home)).toBe("ccline");
  });
});

describe("rol ayar dosyası statusline taşır (uçtan uca)", () => {
  it("her terminal rolünün ayarında komut var, kanca dosyası yazılır", () => {
    const dir = join(tmp, "ekip");
    mkdirSync(dir, { recursive: true });
    for (const role of teamRoleList().slice(0, 3)) {
      const { settings } = writeRoleFiles(dir, role, { sessionHook: true });
      const s = JSON.parse(readFileSync(settings, "utf8"));
      expect(s.statusLine?.type).toBe("command");
      expect(s.statusLine.command).toContain(statuslineFile(dir, role.id).replace(/\\/g, "/"));
    }
    expect(readFileSync(join(dir, "statusline-hook.mjs"), "utf8")).toBe(STATUSLINE_HOOK);
  });
});

describe("canlı toplam seçimi", () => {
  const sl = (time: string, total = 70_000, sessionId = "s-1") => ({
    time,
    sessionId,
    total,
    window: 400_000,
  });
  const t = { context: 60_000, usageTime: "2026-12-06T10:00:00.000Z", window: 200_000 };

  it("bu oturumun daha yeni statusline'ı: toplam ve pencere ondan", () => {
    expect(liveContext(t, sl("2026-12-06T10:00:01.000Z"), "s-1")).toEqual({
      total: 70_000,
      window: 400_000,
      time: "2026-12-06T10:00:01.000Z",
    });
  });

  it("statusline eskiyse (atlanmış güncelleme) toplam kayıttan, pencere statusline'dan", () => {
    expect(liveContext(t, sl("2026-12-06T09:59:00.000Z"), "s-1")).toMatchObject({
      total: 60_000,
      window: 400_000,
    });
  });

  it("başka oturumun dosyası sayılmaz; pencere son ölçümden", () => {
    expect(liveContext(t, sl("2026-12-06T10:00:01.000Z", 99_000, "eski"), "s-1")).toMatchObject({
      total: 60_000,
      window: 200_000,
    });
  });

  it("özetlemeden sonra ilk cevaba dek (kayıtta bağlam yok) bilinmez", () => {
    expect(liveContext({ context: null }, sl("2026-12-06T10:00:01.000Z"), "s-1")).toBeNull();
  });
});
