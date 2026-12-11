import { mkdirSync, mkdtempSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFile, scan } from "./cache";
import { windowSummary, roleClass, processLine, newState, type FileState } from "./scan";

const now = Date.parse("2026-11-11T12:00:00Z");
const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

function assistant(
  id: string,
  minutesAgo: number,
  usage: Partial<
    Record<
      "input_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens" | "output_tokens",
      number
    >
  >,
  model = "claude-opus-5-5",
): string {
  return JSON.stringify({
    parentUuid: "x",
    isSidechain: false,
    message: { id, model, role: "assistant", content: [{ type: "text", text: "ç" }], usage },
    requestId: `req_${id}`,
    type: "assistant",
    timestamp: iso(minutesAgo),
  });
}
const name = (agentName: string) =>
  JSON.stringify({ type: "agent-name", agentName, sessionId: "s" });
const user = (text: string) =>
  JSON.stringify({
    type: "user",
    entrypoint: "cli",
    message: { role: "user", content: text },
    timestamp: iso(0),
  });

describe("satır işleme", () => {
  it("aynı mesaj kimliğinin tekrarlanan satırlarını bir kez sayar", () => {
    const d = newState();
    const s = assistant("m1", 10, {
      input_tokens: 2,
      cache_creation_input_tokens: 100,
      cache_read_input_tokens: 5000,
      output_tokens: 40,
    });
    processLine(d, s);
    processLine(d, s);
    processLine(d, s);
    const o = windowSummary(new Map([["a", d]]), now - 60 * 60_000);
    expect(o.satirlar[0]).toMatchObject({
      giris: 2,
      yazma: 100,
      okuma: 5000,
      cikis: 40,
      toplam: 142,
    });
  });

  it("agent-name kaydından rolü, kullanıcı satırından giriş noktasını alır", () => {
    const d = newState();
    processLine(d, user('{"type":"assistant" sahte'));
    processLine(d, name("yazilim2"));
    expect(d.giris).toBe("cli");
    expect(roleClass(d.ad, d.giris)).toEqual({ id: "calisan2", grup: "calisan" });
  });

  it("boş ve sentetik satırları saymaz", () => {
    const d = newState();
    processLine(d, assistant("s", 1, { input_tokens: 0, output_tokens: 0 }, "<synthetic>"));
    expect(Object.keys(d.kovalar)).toHaveLength(0);
  });
});

describe("rol sınıfı", () => {
  it("koordinatörler, deneme yığını, adsız SDK ve elle açılan oturum", () => {
    expect(roleClass("koordinator-robot-projesi", "sdk-ts").grup).toBe("koordinator");
    expect(roleClass("koordinator", "sdk-ts").id).toBe("koordinator");
    expect(roleClass("deneme-calisan1", "cli").grup).toBe("arka-plan");
    expect(roleClass(null, "sdk-cli").id).toBe("sistem");
    expect(roleClass(null, "sdk-cli", "C--Workspace-veri-gecici-tiktok-icini-gor").id).toBe(
      "video-hatti",
    );
    expect(roleClass("deneme-calisan1", "cli").id).toBe("deneme");
    expect(roleClass("Dosya listesi kontrol", "claude-desktop").grup).toBe("elle");
    expect(roleClass(null, "cli").grup).toBe("elle");
  });
});

describe("pencere özeti", () => {
  it("pencere dışını atar, yardımcı ajanı sahibine yazar, modeli rolün kendi oturumundan alır", () => {
    const main = newState();
    processLine(main, name("calisan6"));
    processLine(
      main,
      assistant("a1", 30, { input_tokens: 10, output_tokens: 90 }, "claude-fable-5-2"),
    );
    processLine(main, assistant("a2", 400, { input_tokens: 1000 }, "claude-fable-5-2"));
    const sub: FileState = newState("ana");
    processLine(
      sub,
      assistant("b1", 20, { input_tokens: 5, output_tokens: 15 }, "claude-sonnet-5"),
    );
    const o = windowSummary(
      new Map([
        ["ana", main],
        ["alt", sub],
      ]),
      now - 5 * 3600_000,
    );
    expect(o.toplam).toBe(120);
    expect(o.satirlar).toHaveLength(1);
    expect(o.satirlar[0]).toMatchObject({ id: "calisan6", toplam: 120, yardimci: 20 });
    // model etiketi yalnız rolün kendi oturumundan (yardımcı ajanın Sonnet'i sayılmaz)
    expect(o.satirlar[0]!.modeller).toEqual([{ model: "claude-fable-5-2", toplam: 100 }]);
  });
});

describe("artımlı okuma", () => {
  it("yarım satırı bekletir, sonraki okumada yalnız yeni baytları işler", async () => {
    const root = mkdtempSync(join(tmpdir(), "tk-"));
    const path = join(root, "a.jsonl");
    const s1 = assistant("m1", 5, { input_tokens: 1, output_tokens: 9 });
    const s2 = assistant("m2", 4, { input_tokens: 2, output_tokens: 8 });
    writeFileSync(path, `${name("calisan1")}\n${s1}\n${s2.slice(0, 50)}`);
    const f = newState();
    await readFile(path, f, Buffer.byteLength(`${name("calisan1")}\n${s1}\n${s2.slice(0, 50)}`));
    expect(windowSummary(new Map([["a", f]]), 0).toplam).toBe(10);
    appendFileSync(path, `${s2.slice(50)}\n`);
    const size = Buffer.byteLength(`${name("calisan1")}\n${s1}\n${s2}\n`);
    await readFile(path, f, size);
    expect(f.ofset).toBe(size);
    expect(windowSummary(new Map([["a", f]]), 0).toplam).toBe(20);
  });

  it("proje klasörlerini ve yardımcı ajan dosyalarını tarar, eski dosyayı atlar", async () => {
    const root = mkdtempSync(join(tmpdir(), "tk-"));
    const p = join(root, "C--workspace");
    mkdirSync(join(p, "s1", "subagents"), { recursive: true });
    writeFileSync(
      join(p, "s1.jsonl"),
      `${name("calisan3")}\n${assistant("x", 3, { output_tokens: 7 })}\n`,
    );
    writeFileSync(
      join(p, "s1", "subagents", "agent-1.jsonl"),
      `${assistant("y", 2, { output_tokens: 3 })}\n`,
    );
    const d = { dosyalar: new Map<string, FileState>(), taramaZamani: null as number | null };
    await scan(d, Date.now(), root);
    const o = windowSummary(d.dosyalar, 0);
    expect(o.satirlar).toEqual([
      expect.objectContaining({ id: "calisan3", toplam: 10, yardimci: 3 }),
    ]);
    // ikinci tarama değişmeyen dosyayı yeniden okumaz (kova sayısı aynı kalır)
    await scan(d, Date.now(), root);
    expect(windowSummary(d.dosyalar, 0).toplam).toBe(10);
  });
});

describe("proje klasörü", () => {
  it("Windows yolundan video hattı klasörünü tanır", () => {
    const d = newState();
    processLine(d, JSON.stringify({ type: "user", entrypoint: "sdk-cli", timestamp: iso(1) }));
    processLine(d, assistant("v", 1, { output_tokens: 5 }));
    const path = String.raw`C:\Users\m\.claude\projects\C--Workspace-veri-gecici-tiktok-x\a.jsonl`;
    expect(windowSummary(new Map([[path, d]]), 0).satirlar[0]!.id).toBe("video-hatti");
  });
});
