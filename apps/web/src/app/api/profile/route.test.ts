// /api/profile uçtan uca: tam metni okur, yazar, yedek alır, çakışmayı ve hatalı metni reddeder.
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { kurulumOnbellekSifirla } from "@workspace/shared/kurulum-yukle";
import { GET, PUT } from "./route";

const EXAMPLE = "# Profil\n\n## Tasarım\n- Sade, koyu tema, tek vurgu rengi.\n";

describe("/api/profile", () => {
  let dir: string;
  let profile: string;
  const oldEnv = { ...process.env };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-profile-"));
    mkdirSync(join(dir, "veri"));
    process.env.WORKSPACE_ROOT = dir;
    process.env.SETUP_DATA = join(dir, "veri");
    writeFileSync(
      join(dir, "veri", "kurulum.json"),
      JSON.stringify({ yollar: { profil: "owner-profile.md" } }),
    );
    profile = join(dir, "veri", "owner-profile.md");
    writeFileSync(profile, EXAMPLE, "utf8");
    kurulumOnbellekSifirla();
  });
  afterEach(() => {
    process.env = { ...oldEnv };
    kurulumOnbellekSifirla();
    rmSync(dir, { recursive: true, force: true });
  });

  const put = (markdown: unknown, etag?: string | null) =>
    PUT(
      new Request("http://x", {
        method: "PUT",
        headers: etag ? { "if-match": etag } : {},
        body: JSON.stringify({ markdown }),
      }),
    );

  it("kaydeder ve geri okur; yedek alır", async () => {
    const g = GET();
    expect(await g.json()).toEqual({ markdown: EXAMPLE });
    const newValue = `${EXAMPLE}- Yeni karar\n`;
    const r = await put(newValue, g.headers.get("etag"));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ markdown: newValue });
    expect(await GET().json()).toEqual({ markdown: newValue });
    expect(readFileSync(profile, "utf8")).toBe(newValue);
    const backups = readdirSync(join(dir, "veri", "yedek", "profile"));
    expect(backups).toHaveLength(1);
    expect(readFileSync(join(dir, "veri", "yedek", "profile", backups[0]!), "utf8")).toBe(EXAMPLE);
  });

  it("sabit bağlantıyı koparmaz: kimlik kopyası da yeni metni görür, dosya aynı kalır", async () => {
    // Canlıda data\owner-profile.md ile knowledge\identity\owner-profile.md aynı dosya (sabit bağlantı).
    mkdirSync(join(dir, "identity"));
    const identity = join(dir, "identity", "owner-profile.md");
    linkSync(profile, identity);
    const before = statSync(profile);
    const newValue = `${EXAMPLE}- Bağlantı korunur\n`;
    const r = await put(newValue, GET().headers.get("etag"));
    expect(r.status).toBe(200);
    expect(readFileSync(identity, "utf8")).toBe(newValue);
    const after = statSync(profile);
    expect(after.ino).toBe(before.ino);
    expect(after.nlink).toBe(2);
    expect(statSync(identity).ino).toBe(after.ino);
  });

  it("arada değişmişse 409", async () => {
    const etag = GET().headers.get("etag");
    writeFileSync(profile, `${EXAMPLE}- Ekip reti\n`, "utf8");
    const r = await put(`${EXAMPLE}- Benim\n`, etag);
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe("conflict");
    expect(readFileSync(profile, "utf8")).toContain("Ekip reti");
  });

  it("boş ya da başlıksız metni reddeder", async () => {
    expect((await put("")).status).toBe(400);
    const r = await put(`başlıksız ${"x".repeat(80)}`);
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe("no-heading");
    expect(readFileSync(profile, "utf8")).toBe(EXAMPLE);
  });
});
