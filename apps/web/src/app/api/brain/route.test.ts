// /api/brain uçtan uca: ağaç, okuma, kayıt (commit), çakışma ve Ayarlar > Profil ile aynı dosya/sürüm.
import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { kurulumOnbellekSifirla } from "@workspace/shared/kurulum-yukle";
import { GET as tree } from "./route";
import { GET as readFile, PUT as saveFile } from "./file/route";
import { GET as history } from "./history/route";
import { POST as revert } from "./revert/route";
import { GET as search } from "./search/route";
import { GET as readProfile, PUT as saveProfile } from "../profile/route";

const PROFILE = "# Profil\n\n## Tasarım\n- Sade, koyu tema, tek vurgu rengi.\n";
const git = (dir: string, ...a: string[]) =>
  execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", windowsHide: true }).trim();
const url = (p: string) => `http://127.0.0.1/api/brain${p}`;
const put = (id: string, body: unknown, etag: string | null) =>
  new Request(url(`/file?id=${encodeURIComponent(id)}`), {
    method: "PUT",
    headers: { "content-type": "application/json", ...(etag ? { "if-match": etag } : {}) },
    body: JSON.stringify(body),
  });

describe("/api/brain", () => {
  let dir: string;
  let brain: string;
  const oldEnv = { ...process.env };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-brain-api-"));
    const veri = join(dir, "veri");
    brain = join(veri, "beyin");
    mkdirSync(join(brain, "kimlik"), { recursive: true });
    mkdirSync(join(brain, "dersler"), { recursive: true });
    process.env.WORKSPACE_ROOT = dir;
    process.env.SETUP_DATA = veri;
    writeFileSync(
      join(veri, "kurulum.json"),
      JSON.stringify({ yollar: { profil: "owner-profile.md" } }),
    );
    writeFileSync(join(veri, "owner-profile.md"), PROFILE);
    linkSync(join(veri, "owner-profile.md"), join(brain, "kimlik", "owner-profile.md"));
    writeFileSync(join(brain, "dersler", "kisa-yaz.md"), "# Kısa yaz\n\nUzun açıklama yapma.\n");
    git(brain, "init", "-q", "-b", "main");
    git(brain, "config", "user.email", "t@example.com");
    git(brain, "config", "user.name", "Test");
    git(brain, "add", "-A");
    git(brain, "commit", "-q", "-m", "init");
    kurulumOnbellekSifirla();
  });
  afterEach(() => {
    process.env = { ...oldEnv };
    kurulumOnbellekSifirla();
    rmSync(dir, { recursive: true, force: true });
  });

  it("ağaç ve arama", async () => {
    const t = (await (await tree()).json()) as { files: { id: string; category: string }[] };
    expect(t.files.map((f) => [f.id, f.category])).toEqual([
      ["dersler/kisa-yaz.md", "lessons"],
      ["kimlik/owner-profile.md", "identity"],
    ]);
    const s = (await (await search(new Request(url("/search?q=aciklama")))).json()) as {
      hits: { id: string }[];
    };
    expect(s.hits.map((h) => h.id)).toEqual(["dersler/kisa-yaz.md"]);
  });

  it("kaydet → commit; geçmiş; geri al; sürümsüz ve bilinmeyen dosya reddedilir", async () => {
    const id = "dersler/kisa-yaz.md";
    const r = await readFile(new Request(url(`/file?id=${id}`)));
    const etag = r.headers.get("etag");
    expect(etag).toMatch(/^"[0-9a-f]{16}"$/);
    expect((await saveFile(put(id, { markdown: "x\n" }, null))).status).toBe(428);
    const ok = await saveFile(
      put(id, { markdown: "# Kısa yaz\n\nTek cümle.\n", note: "Daha kısa" }, etag),
    );
    expect(ok.status).toBe(200);
    expect(git(brain, "log", "-1", "--format=%s")).toBe("Daha kısa");
    const h = (await (await history(new Request(url(`/history?id=${id}`)))).json()) as {
      entries: { rev: string }[];
    };
    expect(h.entries).toHaveLength(2);
    const old = (await (
      await history(new Request(url(`/history?id=${id}&rev=${h.entries[1]!.rev}`)))
    ).json()) as { markdown: string };
    expect(old.markdown).toContain("Uzun açıklama");
    const back = await revert(
      new Request(url(`/revert?id=${id}`), {
        method: "POST",
        headers: { "content-type": "application/json", "if-match": ok.headers.get("etag")! },
        body: JSON.stringify({ rev: h.entries[1]!.rev }),
      }),
    );
    expect(back.status).toBe(200);
    expect(readFileSync(join(brain, id), "utf8")).toContain("Uzun açıklama");
    expect((await readFile(new Request(url("/file?id=../kurulum.json")))).status).toBe(404);
  });

  it("profil: Ayarlar > Profil ile aynı sürüm; biri kaydedince diğerinin eski sürümü 409 alır", async () => {
    const id = "kimlik/owner-profile.md";
    const fromSettings = (await readProfile()).headers.get("etag");
    const fromBrain = (await readFile(new Request(url(`/file?id=${id}`)))).headers.get("etag");
    expect(fromBrain).toBe(fromSettings);
    const saved = await saveFile(put(id, { markdown: `${PROFILE}- Yuvarlak köşe.\n` }, fromBrain));
    expect(saved.status).toBe(200);
    // Ayarlar sayfası eski sürümle kaydetmeye çalışırsa üzerine yazmaz.
    const stale = await saveProfile(
      new Request("http://127.0.0.1/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json", "if-match": fromSettings! },
        body: JSON.stringify({ markdown: `${PROFILE}- Başka.\n` }),
      }),
    );
    expect(stale.status).toBe(409);
    expect(readFileSync(join(dir, "veri", "owner-profile.md"), "utf8")).toContain("Yuvarlak köşe");
    // Tersi: Ayarlar kaydedince beyin sayfasının eski sürümü çakışma alır.
    const conflict = await saveFile(put(id, { markdown: `${PROFILE}- Üçüncü.\n` }, fromBrain));
    expect(conflict.status).toBe(409);
  });
});
