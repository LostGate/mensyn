// Düz metinle soru algılayıcısı: gerçek tur sonu mesajları (ekip dökümlerinden, Pixel'in 2026-10-22
// "izin verirseniz commit'lerim" mesajları dahil) ve elle yazılmış sınır durumları.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isAnswerWaiting, answerSentence } from "./awaiting-answer";

const examples = JSON.parse(
  readFileSync(join(import.meta.dirname, "awaiting-answer.samples.json"), "utf8"),
) as { not: string; bekliyor: boolean; metin: string }[];

describe("gerçek döküm örnekleri", () => {
  it.each(examples.map((o) => [o.not, o] as const))("%s", (_, o) => {
    expect(answerSentence(o.metin) !== null, answerSentence(o.metin) ?? "eşleşme yok").toBe(o.bekliyor);
  });
});

describe("sınır durumları", () => {
  const yes = [
    "Bitti. Kenar boşluklarını biraz açtırayım mı, yoksa böyle uygun mu?",
    "Onayın gerek, duruyorum.",
    "Tamam efendim. Hangisini istersiniz? 🙂",
    "Rapor hazır.\n\nKarar sizde: A mı B mi.",
    'Silme için buraya "sil" yazarsanız komutları sırayla çalıştırırım.',
    "Commit'e izin verir misiniz",
    "İki dosyanın da silinmesi sizin kararınız.",
    "Sizin cevabınızı bekliyorum.",
    "Onay kartı #161 açıldı. Renk koyu mu kalsın, açık mı?",
  ];
  const no = [
    "Teslim bloğu koordinatöre gitti.",
    "Yayın ve birleştirme sizin onayınızla olur.",
    "İsterseniz PDF'e de çeviririm.",
    "Byte'ın cevabını bekliyorum; gelince birleştiririm.",
    "Koordinatöre sordum: Studio'yu kim kullanıyor?",
    "Kod:\n```ts\nconst x = a ? b : c; // ne olur?\n```\nTestler geçti.",
    "Sayfa: https://ornek.com/ara?q=1 açık.",
    "Neden yavaştı? Önbellek kapalıydı.\n\nDüzelttim.\n\nTestler geçti.\n\nDal main'e alındı.",
    "Kart #161 açık. Onaylarsanız dalı birleştiririm. Testler geçti.",
    "Onay kartını açtım; izin verirseniz birleştiririm.",
    "Uygulama sürüm 2'ye geçti; yeni sürüm sorunsuz.",
    "",
  ];
  it.each(yes)("cevap bekliyor: %s", (m) => expect(isAnswerWaiting(m)).toBe(true));
  it.each(no)("beklemiyor: %s", (m) => expect(isAnswerWaiting(m)).toBe(false));
});
