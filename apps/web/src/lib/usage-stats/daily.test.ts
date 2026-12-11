import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addToArchive,
  combinedLog,
  emptyArchive,
  periodView,
  addDay,
  addScope,
  type DailyData,
} from "./daily";
import { scan } from "./cache";
import { dayKey, processLine, newState, type FileState, type Bucket } from "./scan";

const name = (agentName: string) =>
  JSON.stringify({ type: "agent-name", agentName, sessionId: "s" });
function assistant(id: string, time: number, exit: number, model = "claude-opus-5-5"): string {
  return JSON.stringify({
    message: { id, model, usage: { input_tokens: 1, output_tokens: exit } },
    type: "assistant",
    timestamp: new Date(time).toISOString(),
  });
}

/** Yerel öğlen (gün sınırına takılmasın). */
const noon = (day: string) => new Date(`${day}T12:00:00`).getTime();

describe("günlük kovalar", () => {
  it("satırları yerel güne ve modele göre toplar", () => {
    const d = newState();
    processLine(d, name("calisan2"));
    processLine(d, assistant("a", noon("2026-11-20"), 9));
    processLine(d, assistant("b", noon("2026-11-20") + 3_600_000, 4, "claude-sonnet-5-5"));
    processLine(d, assistant("c", noon("2026-11-21"), 2));
    expect(d.gunler).toEqual({
      "2026-11-20|claude-opus-5-5": [1, 0, 0, 9],
      "2026-11-20|claude-sonnet-5-5": [1, 0, 0, 4],
      "2026-11-21|claude-opus-5-5": [1, 0, 0, 2],
    });
    expect(dayKey(noon("2026-11-21"))).toBe("2026-11-21");
  });
});

function status(name: string | null, days: Record<string, Bucket>, parent: string | null = null) {
  return { ...newState(parent), ad: name, giris: "cli", gunler: days } satisfies FileState;
}

describe("arşiv", () => {
  it("silinen dosyayı sahibinin rolüyle katlar, iki kez saymaz", () => {
    const files = new Map<string, FileState>([
      ["/p/C--workspace/s1.jsonl", status("calisan1", { "2026-10-01|m": [1, 2, 3, 4] })],
      [
        "/p/C--workspace/s1/subagents/a.jsonl",
        status(null, { "2026-10-01|s": [0, 0, 0, 10] }, "/p/C--workspace/s1.jsonl"),
      ],
    ]);
    const archive = emptyArchive();
    const paths = [...files.keys()];
    addToArchive(archive, paths, files);
    addToArchive(archive, paths, files);
    expect(archive.gunler["2026-10-01"]).toEqual({
      calisan1: { m: [1, 2, 3, 4], s: [0, 0, 0, 10] },
    });
    // önbellekte kalmış olsa da birleşik görünümde bir kez
    expect(combinedLog(archive, files)["2026-10-01"]!.calisan1).toEqual({
      m: [1, 2, 3, 4],
      s: [0, 0, 0, 10],
    });
  });

  it("kapsam aralıklarını birleştirir", () => {
    const a = emptyArchive();
    addScope(a, "2026-10-28", "2026-11-26");
    addScope(a, "2026-11-27", "2026-11-27");
    addScope(a, "2026-12-05", "2026-12-06");
    addScope(a, "2026-11-01", "2026-11-03");
    expect(a.kapsam).toEqual([
      ["2026-10-28", "2026-11-27"],
      ["2026-12-05", "2026-12-06"],
    ]);
  });

  it("tarama diskten silinen dosyayı arşive katlar, kapsamı saklama süresinden başlatır", async () => {
    const root = mkdtempSync(join(tmpdir(), "tg-"));
    const p = join(root, "C--workspace");
    mkdirSync(p, { recursive: true });
    const now = noon("2026-11-26");
    writeFileSync(
      join(p, "a.jsonl"),
      `${name("calisan4")}\n${assistant("x", noon("2026-11-10"), 5)}\n`,
    );
    const d = {
      dosyalar: new Map<string, FileState>(),
      taramaZamani: null as number | null,
      arsiv: emptyArchive(),
    };
    await scan(d, now, root, 30);
    expect(d.arsiv.kapsam).toEqual([["2026-10-28", "2026-11-26"]]);
    rmSync(join(p, "a.jsonl"));
    await scan(d, now, root, 30);
    expect(d.dosyalar.size).toBe(0);
    expect(combinedLog(d.arsiv, d.dosyalar)["2026-11-10"]).toEqual({
      calisan4: { "claude-opus-5-5": [1, 0, 0, 5] },
    });
  });
});

/** Rastgele ama sabit tohumlu veri: [ilk, son] her gün birkaç rol ve model. */
function exampleData(first: string, last: string): DailyData {
  const data: DailyData = {};
  let seed = 7;
  const r = () => (seed = (seed * 48271) % 2147483647) % 1000;
  for (let g = first; g <= last; g = addDay(g, 1)) {
    data[g] = {
      calisan1: { opus: [r(), r(), r(), r()] },
      calisan5: { opus: [r(), 0, r(), r()], sonnet: [r(), r(), 0, r()] },
      "koordinator-workspace": { opus: [r(), r(), r(), r()] },
      elle: { sonnet: [0, 0, 0, r()] },
    };
  }
  return data;
}

describe("dönem görünümü", () => {
  const today = "2026-11-26";
  const data = exampleData("2026-05-01", today);
  const scope: [string, string][] = [["2026-10-28", today]];

  it("rol toplamları ve dilim toplamları genel toplama eşit", () => {
    for (const period of ["7g", "30g", "3a", "6a", "1y"] as const) {
      const v = periodView(data, scope, period, today);
      expect(v.roller.reduce((s, r) => s + r.toplam, 0)).toBe(v.toplam);
      expect(v.dilimler.reduce((s, d) => s + d.toplam, 0)).toBe(v.toplam);
      expect(v.modeller.reduce((s, m) => s + m.toplam, 0)).toBe(v.toplam);
      for (const d of v.dilimler)
        expect(Object.values(d.roller).reduce((s, x) => s + x, 0)).toBe(d.toplam);
      expect(v.giris + v.yazma + v.cikis).toBe(v.toplam);
    }
  });

  it("gruplama: 7 ve 30 gün günlük, 3–6 ay haftalık, 1 yıl aylık", () => {
    const count = (d: Parameters<typeof periodView>[2]) =>
      periodView(data, scope, d, today).dilimler;
    expect(count("7g")).toHaveLength(7);
    expect(count("30g")).toHaveLength(30);
    const week = count("3a");
    expect(week).toHaveLength(13);
    expect(week[0]!.bas).toBe("2026-08-31"); // pazartesi
    expect(week.at(-1)).toMatchObject({ bas: "2026-11-23", bit: today, suruyor: true });
    expect(count("6a")).toHaveLength(26);
    const month = count("1y");
    expect(month).toHaveLength(12);
    expect(month[0]!.bas).toBe("2025-12-01");
    expect(month.at(-1)).toMatchObject({ bas: "2026-11-01", bit: today });
  });

  it("kapsam: kayıt yoksa yok, kapsam dışında veri varsa kısmi, kapsamda tam", () => {
    const month = periodView(data, scope, "1y", today).dilimler;
    expect(month[0]!.kapsam).toBe("yok"); // Aralık 2025: kayıt yok
    expect(month[5]!.kapsam).toBe("kismi"); // Mayıs 2026: veri var, kapsam dışında
    expect(month[10]!.kapsam).toBe("kismi"); // Ekim: 28'inden sonrası kapsamda
    expect(month[11]!.kapsam).toBe("tam"); // Kasım
  });

  it("önceki dönem eksiksizse değişim, değilse null; ortalama bitmiş tam günlerden", () => {
    const seven = periodView(data, scope, "7g", today);
    expect(seven.degisim).not.toBeNull();
    const thirty = periodView(data, scope, "30g", today);
    expect(thirty.degisim).toBeNull(); // önceki 30 gün kapsam dışında
    const fullDays = Object.keys(data).filter((g) => g >= "2026-10-28" && g < today);
    const expected =
      fullDays
        .filter((g) => g >= thirty.bas)
        .reduce(
          (s, g) =>
            s +
            Object.values(data[g]!).reduce(
              (s2, ms) => s2 + Object.values(ms).reduce((s3, k) => s3 + k[0] + k[1] + k[3], 0),
              0,
            ),
          0,
        ) / fullDays.filter((g) => g >= thirty.bas).length;
    expect(thirty.gunlukOrtalama).toBeCloseTo(expected, 6);
    expect(thirty.enYogun!.toplam).toBe(Math.max(...thirty.dilimler.map((d) => d.toplam)));
  });

  it("veri olmayan dönemde boş görünüm", () => {
    const v = periodView({}, [], "6a", today);
    expect(v.toplam).toBe(0);
    expect(v.gunlukOrtalama).toBeNull();
    expect(v.enYogun).toBeNull();
    expect(v.dilimler.every((d) => d.kapsam === "yok")).toBe(true);
  });
});
