// vitest.ortam.mts: testi saran aracın (nazik calistir, calisma teslim) değişkenleri testlere geçmez,
// ağır iş sırası geçici klasördür. `THROTTLE_SLOT=1 LAND_CHECK=1 npm test -- <bu dosya>` ile de geçmeli.
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

const WRAPPER = /^(NAZIK_|LAND_CHECK$|TEST_SLOT)/;

describe("test ortamı", () => {
  it("NAZIK_*, LAND_CHECK ve TEST_SLOT* test sürecinde ve alt süreçlerinde yok (sıra klasörü, ayar, odak, geçmiş dosyası ve günlük klasörü hariç)", () => {
    expect(
      Object.keys(process.env).filter(
        (a) =>
          WRAPPER.test(a) &&
          ![
            "THROTTLE_QUEUE",
            "THROTTLE_CONFIG",
            "THROTTLE_FOCUS",
            "THROTTLE_HISTORY",
            "THROTTLE_LOG",
          ].includes(a),
      ),
    ).toEqual([]);
    const r = spawnSync(
      process.execPath,
      [
        "-e",
        "console.log(Object.keys(process.env).filter((a) => /^(NAZIK_(?!SIRA$|AYAR$|ODAK$|GECMIS$|LOG$)|LAND_CHECK$)/.test(a)).join(','))",
      ],
      { encoding: "utf8", windowsHide: true },
    );
    expect(r.stdout.trim()).toBe("");
  });

  it("ağır iş sırası gerçek veri\\nazik-sira değil, geçici klasör", () => {
    expect(process.env.THROTTLE_QUEUE?.startsWith(tmpdir())).toBe(true);
    expect(process.env.THROTTLE_QUEUE).not.toMatch(/nazik-sira$/);
    expect(process.env.THROTTLE_HISTORY?.startsWith(tmpdir())).toBe(true);
    expect(process.env.THROTTLE_LOG?.startsWith(tmpdir())).toBe(true);
    // Ayar da geçici: testler gerçek veri\nazik.json'daki slot ve sıcaklık eşiğini okumasın.
    expect(process.env.THROTTLE_CONFIG?.startsWith(tmpdir())).toBe(true);
  });
});
