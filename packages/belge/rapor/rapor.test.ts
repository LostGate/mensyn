import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
// Python yoksa (ör. Python kurulmamış makine) atlanır; rapor.py yalnız standart kitaplık kullanır.
const hasPython =
  spawnSync("python", ["-c", "print(1)"], { encoding: "utf8", windowsHide: true }).status === 0;

// rapor.py yapı taşlarının hepsi hatasız HTML üretmeli; tema değişkenleri ve sayı biçimi doğru olmalı.
const script = `
import rapor as R
print(R.fmt_number(1234.5, 1), R.fmt_number(82663))
s = R.page(R.heading("B", "g", 1) + R.summary("Sonuç", ["a"], decision="k")
  + R.stat_cards([R.Stat("1", "x", True)]) + R.cover_number("841", "y")
  + R.bar([("a", 3, True), ("b", 5, False)], "t") + R.dot([("a", 3, True), ("b", 150, False)])
  + R.column([("x", 1, False), ("y", 2, True)]) + R.part_whole([("a", 1, True), ("b", 2, False)])
  + R.unit_chart([("a", 2, True)]) + R.timeline([(0, "t", "o", True), (0.1, "t", "o", False)], 0, 1, [(0, "a")])
  + R.small_multiples([("a", [1, 2], "2", True)], columns=2) + R.matrix(["x"], [("s", [("vurgu", R.chip("yok"))])])
  + R.columns([("a", "b", True)]) + R.table(["a"], [["b"]]) + R.gallery([("x.png", "c")])
  + R.annotated_image("x.png", [(10, 10, "a", "b")]))
for palette in R.PALETTES:
    h = R.document("t", [s], palette=palette, font="editoryal")
    assert 'data-tema="koyu"' in h and f'data-palet="{palette}"' in h and "--zemin: #1e1f22" in h
print("tamam", len(R.PALETTES))
`;

describe.skipIf(!hasPython)("rapor.py", () => {
  it("bütün yapı taşlarıyla koyu temalı belge üretir", () => {
    const r = spawnSync("python", ["-c", script], {
      cwd: here,
      encoding: "utf8",
      timeout: 60_000,
      windowsHide: true,
    });
    expect(r.stderr).toBe("");
    expect(r.stdout.trim().split(/\r?\n/)).toEqual(["1.234,5 82.663", "tamam 3"]);
  });

  it("eski Türkçe adlar ve anahtar sözcükler yeni adlarla aynı HTML'i üretir", () => {
    const old = `
import rapor as R
a = R.sayfa(R.cubuk([("a", 3, True), ("b", 5, False)], baslik_="x", alt="y", kaynak_="z", sirala=False), ust=("u", "v"), sinif="k")
b = R.page(R.bar([("a", 3, True), ("b", 5, False)], title="x", subtitle="y", source_note="z", sort_desc=False), header=("u", "v"), css_class="k")
print(a == b, R.belge("t", [a], palet="kehribar", yazi="sade") == R.document("t", [b], palette="kehribar", font="sade"))
try:
    R.bar([("a", 1, True)], baslik_="x", title="y")
except TypeError:
    print("cift")
`;
    const r = spawnSync("python", ["-c", old], {
      cwd: here,
      encoding: "utf8",
      timeout: 60_000,
      windowsHide: true,
    });
    expect(r.stderr).toBe("");
    expect(r.stdout.trim().split(/\r?\n/)).toEqual(["True True", "cift"]);
  });
});
