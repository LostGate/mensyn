// metin denetle: rapor/teslim metninde yapay dil işaretlerini ve iç ayrıntıları sayar.
// Kaynak: humanizer skill'indeki işaretler + Türkçe'ye özgü kalıplar + #99 incelemesi (b) tasarımı.
// Girdi: sayfa metinleri dizisi (PDF'te sayfa, HTML'de <section class="page">). Çıktı sayılarla döner.

const words = (s) => s.match(/[\p{L}\p{N}'’-]+/gu) ?? [];

// Kalıp sözcükler: anlam katmadan "yapay zekâ yazdı" izlenimi veren sözcük ve öbekler.
export const PATTERN_WORDS = [
  // Türkçe
  "kritik öneme sahip",
  "büyük önem taşı",
  "son derece",
  "oldukça önemli",
  "kapsamlı bir",
  "güçlü bir",
  "sağlam bir",
  "benzersiz",
  "devrim niteliğinde",
  "oyunun kurallarını",
  "yolculuk",
  "sinerji",
  "ekosistem",
  "paradigma",
  "kusursuz",
  "etkileyici",
  "dikkat çekici",
  "altını çiz",
  "göz önünde bulundur",
  "bu bağlamda",
  "bu noktada",
  "söz konusu",
  "önemli bir rol oyna",
  "ön plana çık",
  "değer kat",
  "fark yarat",
  "her zamankinden daha",
  "derinlemesine",
  "titizlikle",
  "çok yönlü",
  "konumlandır",
  "temel taşı",
  "kilit rol",
  "vazgeçilmez",
  "eşsiz",
  "mihenk taşı",
  "yeni bir soluk",
  "çığır aç",
  "zengin bir",
  "dinamik bir",
  "bütüncül",
  "en iyi şekilde",
  "verimliliği artır",
  "deneyimi zenginleştir",
  // İngilizce
  "delve",
  "tapestry",
  "testament",
  "pivotal",
  "crucial",
  "robust",
  "seamless",
  "leverage",
  "showcase",
  "underscore",
  "foster",
  "vibrant",
  "intricate",
  "realm",
  "game-changer",
  "cutting-edge",
  "landscape of",
];

// Türkçe'ye özgü yapay kalıplar (resmî-ağır çeviri dili, hazır geçişler, sahnelenmiş girişler).
export const TURKISH_PATTERNS = [
  {
    ad: "ağır -mektedir/-maktadır",
    re: /\p{L}+(?:mekte|makta)(?:dır|dir|dur|dür)(?![\p{L}\p{N}])/giu,
  },
  {
    ad: "edilgen -lmiştir",
    re: /\p{L}+(?:ilmiş|ılmış|ulmuş|ülmüş|nmiş|nmış|nmuş|nmüş)tir(?![\p{L}\p{N}])|\p{L}+(?:ilmiş|ılmış|ulmuş|ülmüş|nmiş|nmış|nmuş|nmüş)t[ıu]r(?![\p{L}\p{N}])/giu,
  },
  { ad: "'olarak karşımıza çıkıyor'", re: /karşımıza çık/giu },
  {
    ad: "'şunu belirtmek gerekir'",
    re: /(?:belirtmek|vurgulamak|ifade etmek|eklemek) gerek(?:ir|iyor)/giu,
  },
  { ad: "'dikkat çekiyor'", re: /dikkat çek(?:iyor|mektedir|ti)/giu },
  {
    ad: "sahnelenmiş giriş",
    re: /(?:^|[.!?]\s+)(?:Peki|Gelin|İşte|İşin özü|Şimdi gelelim)[\s,]/gu,
  },
  // Yalnız başlıktaki soru: HTML'de <h1-6> (htmlMetni  ile işaretler), Markdown'da "#" satırı.
  // Karar bölümündeki gerçek sorular sayılmaz.
  { ad: "retorik soru başlık", re: /(?:|^#{1,6} |\n#{1,6} )[^\n]{3,120}\?\s*(?:\n|$)/gu },
  { ad: "'ele alınmıştır'", re: /ele al(?:ınmış|ınacak|ınıyor)/giu },
  {
    ad: "'hem … hem de'",
    re: /(?<![\p{L}\p{N}])hem(?<![\p{L}\p{N}])[^.!?]{1,80}(?<![\p{L}\p{N}])hem de(?![\p{L}\p{N}])/giu,
  },
];

// Hazır kapanış ve geçiş cümleleri.
export const CLOSING = [
  /(?:^|[.!?]\s+)(?:Sonuç olarak|Özetle|Kısacası|Sonuçta|Toparlarsak|Özetlemek gerekirse|Tüm bunlar|Bütün bunlar)[\s,]/gu,
  /unutmamak gerekir/giu,
  /bu da gösteriyor ki/giu,
  /gelecek parlak/giu,
  /zaman gösterecek/giu,
  /(?<![\p{L}\p{N}])(?:In conclusion|Ultimately|In summary|Overall,)/gu,
];

// "X değil, Y" karşıtlığı (humanizer: not-X-but-Y).
const NOT_RE = [
  /(?<![\p{L}\p{N}])değil\s*[,;:]\s*\p{L}/giu, // "araç değil, bir yaşam biçimi"
  /(?<![\p{L}\p{N}])yalnızca(?<![\p{L}\p{N}])[^.!?]{1,60}(?<![\p{L}\p{N}])değil(?![\p{L}\p{N}])/giu, // "yalnızca X değil"
  /(?<![\p{L}\p{N}])sadece(?<![\p{L}\p{N}])[^.!?]{1,60}(?<![\p{L}\p{N}])değil(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])not (?:just|only|merely)(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])isn't just(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])it's not(?<![\p{L}\p{N}])[^.!?]{1,60}(?<![\p{L}\p{N}])it's(?![\p{L}\p{N}])/giu,
];

// İç çalışma ayrıntıları: kullanıcıya giden belgede olmamalı.
export const INNER_DETAIL = [
  "worktree",
  "commit",
  "öz puan",
  "çıta tablosu",
  "cita.md",
  "yardımcı ajan",
  "teslim bloğu",
  "calisma teslim",
  "calisma ac",
  "is teslim",
  "is ara",
  "nazik calistir",
  // Yeni komut ve klasör adları (komut-adlari.mjs, yerlesim.mjs)
  "work land",
  "work open",
  "task submit",
  "task progress",
  "throttle run",
  "goz.json",
  "taslak klasör",
  "veri\\gecici",
  "veri/gecici",
  "data\\temp",
  "data/temp",
];

// Kısaltma/terim: ilk geçtiği yerde parantezle ya da tire ile açıklanmalı.
const KNOWN_UNCOUNTED = new Set([
  "PDF",
  "TL",
  "ABD",
  "AB",
  "TR",
  "OK",
  "TV",
  "USB",
  "PC",
  "Wi",
  "AI",
  "TC",
]);

function say(text, re) {
  return [...text.matchAll(re)].map((m) =>
    sample(text, m.index + Math.min(m[0].length, 20), 60),
  );
}

function sample(text, idx, length = 70) {
  const start = Math.max(0, idx - 30);
  return text
    .slice(start, start + length)
    .replace(/\s+/g, " ")
    .trim();
}

function findPatternWord(text) {
  const small = text.toLocaleLowerCase("tr");
  const found = [];
  for (const k of PATTERN_WORDS) {
    const re = new RegExp(`(?<![\\p{L}])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "gu");
    for (const m of small.matchAll(re)) found.push(sample(text, m.index));
  }
  return found;
}

// "A, B ve C" üçlüsü: her öğe 1-3 sözcük. Uzun listeler (4+) sayılmaz, onlar gerçek liste.
const TRIPLE_RE =
  /(?<![\p{L},]\s?)(?:\p{L}+(?:\s\p{L}+){0,2}),\s(?:\p{L}+(?:\s\p{L}+){0,2})\s(?:ve|veya|ya da|and|or)\s\p{L}+(?:\s\p{L}+){0,2}(?=[.,;:!?)]|\s(?:\p{L}+[.!?]))/gu;

function findTriple(text) {
  const result = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    // Dört ve daha fazla öğeli listeyi atla (en az 3 virgül).
    if ((sentence.match(/,/g) ?? []).length >= 3) continue;
    for (const m of sentence.matchAll(TRIPLE_RE)) result.push(m[0]);
  }
  return result;
}

function sentences(text) {
  // Boş satır (HTML blok sonu) ve tablo hücresi ayracı da cümleyi bitirir.
  return text
    .split(/\n\s*\n| · /)
    .map((p) => p.replace(/\s+/g, " "))
    .flatMap((p) => p.split(/(?<=[.!?]["”’]?)\s+(?=[\p{Lu}0-9"“(])/u))
    .filter((c) => words(c).length >= 3);
}

function undescribedTerms(text) {
  const seen = new Set();
  const result = [];
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])[A-ZÇĞİÖŞÜ]{2,6}(?![\p{L}\p{N}])/gu)) {
    const t = m[0];
    if (seen.has(t) || KNOWN_UNCOUNTED.has(t)) continue;
    seen.add(t);
    // Büyük harfli başlık/üst satır (CSS uppercase ya da PDF) terim sayılmaz.
    const window = text
      .slice(Math.max(0, m.index - 24), m.index + t.length + 24)
      .replace(/[^\p{L}]/gu, "");
    if (window.length && (window.match(/\p{Lu}/gu) ?? []).length / window.length > 0.6) continue;
    // "HQ NET (YouTube kanalı)" gibi çok sözcüklü ad: ardışık büyük harfli sözcükler atlanıp açıklama aranır.
    const tail = text.slice(m.index + t.length).replace(/^(?:\s+[A-ZÇĞİÖŞÜ0-9]{2,})+/u, "");
    const later = tail.slice(0, 4);
    const prev = text.slice(Math.max(0, m.index - 2), m.index);
    // "SSH (güvenli uzak bağlantı)", "SSH, yani …", "(SSH)" ya da "SSH: …" açıklanmış sayılır.
    if (
      /^\s*[(:—–-]/.test(later) ||
      /^,\s*yani/.test(text.slice(m.index + t.length, m.index + t.length + 8)) ||
      /\($/.test(prev)
    )
      continue;
    result.push(t);
  }
  return result;
}

/**
 * @param {string[]} pages sayfa sayfa düz metin
 * @param {{ ilkSayfaSiniri?: number }} [option]
 */
export function audit(pages, option = {}) {
  const firstLimit = option.ilkSayfaSiniri ?? 250;
  const all = pages.join("\n\n");
  const wordCount = words(all).length;
  const first = pages[0] ?? "";
  const firstWord = words(first).length;
  const dashes = [...all.matchAll(/[—–]/g)].map((m) => sample(all, m.index));
  const sentenceList = sentences(all);
  const longSentence = sentenceList.filter((c) => words(c).length > 30);

  const trPattern = [];
  for (const k of TURKISH_PATTERNS)
    for (const s of say(all, k.re)) trPattern.push(`${k.ad}: ${s.slice(0, 60)}`);

  const inner = [];
  const small = all.toLocaleLowerCase("tr");
  for (const k of INNER_DETAIL) {
    let i = small.indexOf(k);
    while (i !== -1) {
      inner.push(sample(all, i));
      i = small.indexOf(k, i + k.length);
    }
  }

  const marks = {
    uzunTire: { ad: "Uzun tire (— –)", agir: true, ornek: dashes },
    degilKalibi: {
      ad: '"X değil, Y" kalıbı',
      agir: true,
      ornek: NOT_RE.flatMap((re) => say(all, re)),
    },
    kapanis: {
      ad: "Hazır kapanış/geçiş",
      agir: true,
      ornek: CLOSING.flatMap((re) => say(all, re)),
    },
    kalipSozcuk: { ad: "Kalıp sözcük", agir: true, ornek: findPatternWord(all) },
    trKalip: { ad: "Türkçe yapay kalıp", agir: true, ornek: trPattern },
    icAyrinti: { ad: "İç çalışma ayrıntısı", agir: true, ornek: inner },
    ucluSiralama: { ad: "Üçlü sıralama (A, B ve C)", agir: false, ornek: findTriple(all) },
    uzunCumle: {
      ad: "Uzun cümle (>30 sözcük)",
      agir: false,
      ornek: longSentence.map((c) => c.slice(0, 80)),
    },
    aciklamasizTerim: { ad: "Açıklamasız kısaltma", agir: false, ornek: undescribedTerms(all) },
  };
  for (const v of Object.values(marks)) v.sayi = v.ornek.length;

  const firstPage = {
    kelime: firstWord,
    sinir: firstLimit,
    sonucVar: /(?<![\p{L}\p{N}])Sonuç(?![\p{L}\p{N}])/u.test(first),
    bulguVar: /bulgu/iu.test(first),
  };
  firstPage.gecti = firstPage.sonucVar && firstPage.bulguVar && firstWord <= firstLimit;

  // Yumuşak eşikler: üçlü ve uzun cümle tamamen yasak değil, yoğunluk ölçülür.
  const perMille = (n) => (wordCount ? (n * 1000) / wordCount : 0);
  const heavyTotal = Object.values(marks)
    .filter((v) => v.agir)
    .reduce((t, v) => t + v.sayi, 0);
  const softPassed =
    perMille(marks.ucluSiralama.sayi) <= 3 &&
    (sentenceList.length ? marks.uzunCumle.sayi / sentenceList.length : 0) <= 0.1 &&
    marks.aciklamasizTerim.sayi === 0;

  return {
    kelimeSayisi: wordCount,
    cumleSayisi: sentenceList.length,
    ortalamaCumle: sentenceList.length
      ? +(words(sentenceList.join(" ")).length / sentenceList.length).toFixed(1)
      : 0,
    ilkSayfa: firstPage,
    isaretler: marks,
    agirToplam: heavyTotal,
    gecti: firstPage.gecti && heavyTotal === 0 && softPassed,
  };
}

// ------------------------------------------------------------ girdi okuma

export function htmlPages(html) {
  const clean = html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    // Alıntı (okur yorumu, kaynaktan aynen aktarılan metin) yazarın dili değildir:
    // class="... alinti ..." ya da data-alinti taşıyan öğe sayılmaz.
    .replace(
      /<(td|p|blockquote|span|div|q)\s[^>]*(?:class="(?:[^"]*\s)?alinti(?:\s[^"]*)?"|data-alinti)[^>]*>[\s\S]*?<\/\1>/gi,
      " ",
    );
  const parts = clean.split(/<section\s[^>]*class="(?:[^"]*\s)?page(?:\s[^"]*)?"[^>]*>/i);
  const pages = (parts.length > 1 ? parts.slice(1) : parts).map(htmlText);
  return pages.filter((s) => s.trim());
}

export function htmlText(html) {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n\n")
    .replace(/<\/(?:p|li|h\d|tr|div|figcaption|text|ol|ul|table|figure)>/gi, "\n\n")
    .replace(/<\/t[dh]>/gi, " · ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]*(?:\n[ \t]*)+/g, "\n\n")
    .trim();
}

export function mdPages(md) {
  // Sayfa ayracı: tek başına "---" satırı ya da "<!-- sayfa -->"; yoksa ikinci "## " başlığına kadar ilk sayfa.
  const separator = md.split(/\n(?:---|<!--\s*sayfa\s*-->)\n/);
  if (separator.length > 1) return separator;
  const i = md.search(/\n## /);
  const j = i === -1 ? -1 : md.slice(i + 1).search(/\n## /);
  if (j === -1) return [md];
  return [md.slice(0, i + 1 + j), md.slice(i + 1 + j)];
}

// ------------------------------------------------------------ biçimleme

export function report(result, file) {
  const s = [];
  s.push(`${file}`);
  s.push(
    `  ${result.kelimeSayisi} sözcük · ${result.cumleSayisi} cümle · ortalama ${String(result.ortalamaCumle).replace(".", ",")} sözcük/cümle`,
  );
  const i = result.ilkSayfa;
  s.push(
    `  İlk sayfa: ${i.kelime}/${i.sinir} sözcük · Sonuç ${i.sonucVar ? "var" : "YOK"} · bulgular ${i.bulguVar ? "var" : "YOK"} → ${i.gecti ? "geçti" : "KALDI"}`,
  );
  for (const v of Object.values(result.isaretler)) {
    const example = v.ornek
      .slice(0, 3)
      .map((o) => `"${o}"`)
      .join(" | ");
    s.push(
      `  ${v.agir ? "●" : "○"} ${v.ad.padEnd(30)} ${String(v.sayi).padStart(4)}${example ? "   " + example : ""}`,
    );
  }
  s.push(`  Ağır işaret toplamı: ${result.agirToplam} → ${result.gecti ? "GEÇTİ" : "KALDI"}`);
  return s.join("\n");
}

export function comparison(old, fresh, oldName, newName) {
  const s = [`Karşılaştırma: ${oldName} → ${newName}`, `  ${"İşaret".padEnd(32)} eski  yeni`];
  for (const [k, v] of Object.entries(old.isaretler)) {
    s.push(
      `  ${v.ad.padEnd(32)} ${String(v.sayi).padStart(4)}  ${String(fresh.isaretler[k].sayi).padStart(4)}`,
    );
  }
  s.push(
    `  ${"İlk sayfa sözcük".padEnd(32)} ${String(old.ilkSayfa.kelime).padStart(4)}  ${String(fresh.ilkSayfa.kelime).padStart(4)}`,
  );
  s.push(
    `  ${"Ortalama cümle (sözcük)".padEnd(32)} ${String(old.ortalamaCumle).padStart(4)}  ${String(fresh.ortalamaCumle).padStart(4)}`,
  );
  s.push(
    `  ${"Ağır işaret toplamı".padEnd(32)} ${String(old.agirToplam).padStart(4)}  ${String(fresh.agirToplam).padStart(4)}`,
  );
  s.push(
    `  Sonuç: eski ${old.gecti ? "geçti" : "kaldı"} · yeni ${fresh.gecti ? "geçti" : "kaldı"}`,
  );
  return s.join("\n");
}
