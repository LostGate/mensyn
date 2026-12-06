import { describe, expect, it } from "vitest";
import { PENDING_BACKUP, meaningfulSummary, isClaudeLine, summaryClear } from "./bekleyen-ozet";

// Claude Code 2.1.334 açılış afişi (Luna'nın terminalinde araç çıktısı olarak görünen iç içe oturum,
// 2026-12-03; konuşma kaydından aynen).
const POSTER = [
  " ▐▛███▛█   Claude Code v2.1.334",
  "▝▜██████▀  Opus 5.5 with high effort · Claude Max",
  " ▝▝   ▝▝   C:\\workspace\\veri\\gecici\\kart-katman\\oturum",
].join("\n");

describe("ozetTemizle", () => {
  it("bildirime giden ham afiş metni anlamlı özet sayılmaz", () => {
    // Windows bildiriminde görünen gövde (ekran görüntüsü 7112baee), ⎿ araç çıktısı işaretiyle.
    expect(
      summaryClear(
        "⎿ ▐▛███▜▌ Claude Code v2.1.334: ▝▜█████▛▘ Opus 5.5 with high effort · Claude Max",
      ),
    ).toBeNull();
    expect(summaryClear("▐▛███▜▌ Claude Code v2.1.334")).toBeNull();
    expect(summaryClear("▝▜█████▛▘ Opus 5.5 with high effort · Claude Max")).toBeNull();
  });

  it("afiş satırları atılır, alttaki gerçek soru kalır", () => {
    expect(summaryClear(`${POSTER}\nKapak için koyu mu açık mı?`)).toBe(
      "C:\\workspace\\veri\\gecici\\kart-katman\\oturum Kapak için koyu mu açık mı?",
    );
    expect(summaryClear(`${POSTER.split("\n").slice(0, 2).join("\n")}\nKapak koyu mu?`)).toBe(
      "Kapak koyu mu?",
    );
  });

  it("ANSI kodu, kutu/blok çizimi ve terminal işaretleri silinir", () => {
    expect(summaryClear("\x1b[1m\x1b[38;5;208mnpm install\x1b[0m")).toBe("npm install");
    expect(summaryClear("╭────────╮\n│ ❯ Devam edeyim mi? │\n╰────────╯")).toBe("Devam edeyim mi?");
    expect(summaryClear("  ⎿  ☐ Renk")).toBe("Renk");
  });

  it("yalnız süs ya da alt bilgi kalırsa null", () => {
    expect(summaryClear("─".repeat(40))).toBeNull();
    expect(summaryClear("▐▛███▜▌ ▝▜█████▛▘")).toBeNull();
    expect(summaryClear("⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt")).toBeNull();
    expect(summaryClear("? for shortcuts")).toBeNull();
    expect(summaryClear("")).toBeNull();
    expect(summaryClear(null)).toBeNull();
  });

  it("sade metne dokunmaz; komut işaretleri korunur; uzun metin kesilir", () => {
    expect(summaryClear("Komut: npm install --save-dev vitest && npm test || true")).toBe(
      "Komut: npm install --save-dev vitest && npm test || true",
    );
    expect(summaryClear("Renk? · Boyut?")).toBe("Renk? · Boyut?");
    expect(summaryClear("Saat 12:30'da mı?")).toBe("Saat 12:30'da mı?");
    const long = summaryClear("a".repeat(300), 50)!;
    expect(long).toHaveLength(50);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("claudeSatiriMi / anlamliOzet", () => {
  it("afiş satırını tanır, gerçek başlığı tanımaz", () => {
    expect(isClaudeLine("⎿  ▐▛███▜▌   Claude Code v2.1.334")).toBe(true);
    expect(isClaudeLine("Bash command")).toBe(false);
  });

  it("sabit yedek metinler bildirimde özet sayılmaz", () => {
    for (const y of Object.values(PENDING_BACKUP)) expect(meaningfulSummary(y)).toBeNull();
    expect(meaningfulSummary("Komut: npm install")).toBe("Komut: npm install");
  });
});
