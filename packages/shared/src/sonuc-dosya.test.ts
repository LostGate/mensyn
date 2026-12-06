import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isHiddenPath, resultFileResolve } from "./sonuc-dosya";

describe("sonuç dosyası: gizli dosyalar sunulmaz", () => {
  it("terminal sunucusu anahtarı, push özel anahtarı ve kimlik dosyaları gizli", () => {
    for (const name of [
      "terminal-sunucusu.json",
      "terminal-server.json",
      "push-anahtar.json",
      "push-key.json",
      ".env",
      "id_ed25519",
      ".npmrc",
      "workspace.sqlite",
      ".credentials.json",
    ])
      expect(isHiddenPath(["veri", "ekip", name]), name).toBe(true);
    expect(isHiddenPath(["projeler", "a", "deliverables", "rapor.pdf"])).toBe(false);
  });

  it("çözümleyici anahtar dosyasını reddeder, sıradan dosyayı verir", () => {
    const root = mkdtempSync(join(tmpdir(), "sonuc-dosya-"));
    mkdirSync(join(root, "veri", "ekip"), { recursive: true });
    const key = join(root, "veri", "ekip", "terminal-sunucusu.json");
    const ok = join(root, "veri", "rapor.md");
    writeFileSync(key, '{"anahtar":"x"}');
    writeFileSync(ok, "# rapor");
    expect(resultFileResolve(key, root)).toBeNull();
    expect(resultFileResolve(ok, root)).not.toBeNull();
  });
});
