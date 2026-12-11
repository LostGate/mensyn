// Sesli mod: seslendirilecek metinden okunamayan parçaları (yol, adres, SHA, parça kodu, tanımlayıcı,
// sembol) ayıklar; kalan cümleyi toparlar, anlamsız kalan cümleyi düşürür. Ekrandaki metne dokunmaz.

/** Ekranda kalan bölüm başlıkları: başlıktan sonrası (cevap sonuna dek) seslendirilmez. */
const SECTION_NAME =
  /^(kaynak|kaynaklar|kaynakça|kaynak listesi|kaynaklar ve bağlantılar|bağlantılar|sources|references|ekran notu|ekran notları|ekran için not)$/u;

/** Satırın (ya da akan parçanın) başında ekran bölümü başlığı var mı ("Kaynaklar:", "## Sources", "**Ekran notu:** …")? */
export function isSectionStart(text: string): boolean {
  const s = text
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s?/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/[*_]/g, "")
    .trimStart()
    .toLocaleLowerCase("tr");
  const m = /^([\p{L} ]{3,30}?)\s*(:|$)/u.exec(s);
  if (!m) return false;
  const name = m[1]!.trim();
  // İki nokta yoksa satırın tamamı başlık olmalı ("Kaynaklar" tek başına).
  if (m[2] === "" && s.replace(/[.\s]+$/, "") !== name) return false;
  return SECTION_NAME.test(name);
}

/** Dosya adı uzantıları (okunmaz). */
const EXTENSION =
  "ts|tsx|js|jsx|mjs|cjs|json|jsonl|md|mdx|txt|log|py|lua|luau|rbxl|rbxm|html|htm|css|scss|yml|yaml|toml|ini|env|cfg|conf|csv|tsv|xlsx|xls|docx|doc|pptx|pdf|png|jpg|jpeg|gif|webp|svg|mp4|mov|wav|mp3|ogg|zip|7z|tar|gz|exe|dll|bat|cmd|ps1|sh|sql|db|sqlite|lock|kicad_pcb|kicad_sch|kicad_pro|step|stp|stl|obj|fbx|glb|gltf|blend|sldprt|sldasm|ino|cpp|hpp|c|h|rs|go|java|kt|swift|xml|bin|hex|uf2";
const FILE_NAME = new RegExp(`^[\\p{L}\\p{N}_.@+-]*\\.(${EXTENSION})$`, "iu");

/** Harf/rakam öbek sayısı (ayırıcılar yok sayılır): KF3600C18D4 → KF·3600·C·18·D·4 = 6. */
function clusterCount(s: string): {
  cluster: number;
  length: number;
  letter: boolean;
  digit: boolean;
} {
  const an = s.replace(/[^\p{L}\p{N}]/gu, "");
  const clusters = an.match(/\p{L}+|\p{N}+/gu) ?? [];
  return {
    cluster: clusters.length,
    length: an.length,
    letter: /\p{L}/u.test(an),
    digit: /\p{N}/u.test(an),
  };
}

/** Sözcük (baş/son noktalaması ve Türkçe eki ayrılmış) okunmayacak bir belirteç mi? */
export function isUnreadable(core: string): boolean {
  const t = core;
  if (!t) return false;
  if (t.includes("\\")) return true; // Windows yolu, kaçış
  if (/^[A-Za-z]:[\\/]?$/.test(t) || /^[A-Za-z]:[\\/]/.test(t)) return true;
  if (/:\/\//.test(t) || /^(https?:|www\.|ftp:|file:|mailto:|uds:)/i.test(t)) return true;
  if (t.includes("@") && t.length > 1) return true; // e-posta, @rol, @paket
  if (/^(\.{1,2}|~)?\/./.test(t)) return true; // /usr/bin, ./x, ~/x
  const italic = (t.match(/\//g) ?? []).length;
  if (italic >= 2) return true;
  if (italic === 1) {
    const [sol, right] = t.split("/") as [string, string];
    if (
      sol.includes(".") ||
      FILE_NAME.test(right) ||
      /[_-]/.test(sol + right) ||
      /\p{N}/u.test(sol + right)
    )
      // Kesir ("1/2", "24/7") okunur.
      if (!/^\p{N}+\/\p{N}+$/u.test(t)) return true;
  }
  if (FILE_NAME.test(t)) {
    // Node.js, Next.js gibi ürün adları okunur.
    if (/^\p{Lu}[\p{L}]*\.js$/u.test(t)) return false;
    return true;
  }
  if (/^[a-z][\w-]+(\.[a-z_][\w-]+)+$/.test(t)) return true; // claude.ai, process.env ("e.g" okunur)
  if (/^(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}$/i.test(t)) return true; // commit SHA
  if (/\p{L}_|_\p{L}|_\p{N}|\p{N}_|^_|_$/u.test(t)) return true; // snake_case, _x
  if (t.length >= 7 && /^\p{Ll}{2,}\p{Lu}/u.test(t)) return true; // camelCase (macOS okunur)
  if (/\(\)$|::|=|[{}<>|^[\]]|\$(?!\d)/.test(t)) return true; // çağrı, operatör, $DEGISKEN
  if (/^--\p{L}/u.test(t)) return true; // --bayrak
  if (/^#\D/u.test(t)) return true; // #etiket
  const o = clusterCount(t);
  if (o.letter && o.digit && ((o.length >= 8 && o.cluster >= 3) || o.cluster >= 5)) return true; // parça kodu
  return false;
}

/** Yalnız bunlardan oluşan cümle, işaret ettiği şey çıkınca anlamsızdır ("Dosya yolu:", "Commit"). */
const LABEL = new Set(
  (
    "dosya dosyası dosyalar dosyaları yol yolu yollar yolları klasör klasörü klasörler tam " +
    "commit commiti sha hash dal dalı branch kod kodu kodlar komut komutu bağlantı bağlantısı bağlantılar " +
    "link linki adres adresi adresler url parça parçası model modeli numara numarası no ürün ürünü " +
    "örnek örn bkz kaynak kaynaklar kaynakça not ekran ve ile şu şurada burada şuraya buraya için " +
    "çıktı çıktısı kanıt path id kimlik sürüm sürümü versiyon hata hatası satır satırı sonuç sonucu " +
    "konum konumu yer yeri iş işi görev görevi kart kartı"
  ).split(" "),
);

const SYMBOL =
  /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u2190-\u23FF\u2460-\u24FF\u2500-\u27BF\u2900-\u2BFF]|\uFE0E|\uFE0F|\u200D|\u20E3/gu;

const wordSay = (s: string) => (s.match(/\p{L}+(?:['’]\p{L}+)?/gu) ?? []).length;

/** Çıkarılan parçanın yer tutucusu (toparlamada iz sürmek için; sonunda silinir). */
const TRACE = String.fromCharCode(0xe000);
/** "kaydettim: <yol>" kalıbı: iki noktadan sonra yalnız çıkan parçalar var. */
const COLON_TRACE = new RegExp(`[:;]\\s*(?:${TRACE}[\\s.,;:]*)+(?=\\p{Lu}|$)`, "gu");

/** Yan cümle (virgül, noktalı virgül ya da cümle sonuna dek) çıkan parça yüzünden yalnız etiket kaldıysa düşer. */
function gatherSideSentences(s: string): string {
  return s
    .split(/(?<=[,;.!?…])(?=\s)/)
    .map((p) => {
      if (!p.includes(TRACE)) return p;
      const words = p.toLocaleLowerCase("tr").match(/\p{L}+/gu) ?? [];
      if (!words.every((w) => LABEL.has(w))) return p;
      return /[.!?…]$/.test(p.trim()) ? p.trim().slice(-1) : "";
    })
    .join("");
}

/**
 * Düz metinden okunmaz parçaları çıkarır ve kalanı toparlar. Çıkan parça yüzünden cümle anlamsız
 * kaldıysa (tek sözcük ya da yalnız "dosya yolu" gibi etiketler) boş döner.
 */
export function extractUnreadables(text: string): string {
  const remove = () => ` ${TRACE} `;
  let s = text
    .replace(/``/g, remove) // satır içi kod ve kod bloğunun izi (sesliMetin bırakır)
    .replace(/\[\[[^\]]*\]\]/g, remove) // [[...]] işaretleri, wiki bağlantıları
    .replace(/\s*(?:<-+>|<=>|-+>|=+>|<-+|<=+(?=\s)|[←-⇿⟰-⟿⤀-⥿])\s*/gu, ", ") // oklar
    .replace(/\s[·•|]\s/g, ", ") // ayraç işaretleri
    .replace(SYMBOL, " ") // emoji ve semboller (cümlenin anlamını taşımaz)
    .replace(/#(\d+)/g, "$1"); // iş numarası "#88" → "88"

  // Sözcük sözcük: baş/son noktalaması ve Türkçe eki ("…'i") ayrılır, çekirdek denetlenir.
  s = s
    .split(/(\s+)/)
    .map((p) => {
      if (!p || /^\s+$/.test(p) || p === TRACE) return p;
      const m = /^([("'«“‘]*)(.*?)((?:['’]\p{L}+)?)([.,;:!?…)"'»”’]*)$/u.exec(p);
      if (!m) return p;
      const [, bas, core, , son] = m as unknown as [string, string, string, string, string];
      return isUnreadable(core) ? `${bas}${TRACE}${son}` : p;
    })
    .join("");

  const output = s.includes(TRACE);
  if (output) {
    // "kaydettim: <yol>" → "kaydettim."; ardından yalnız etiket kalan yan cümleler düşer.
    s = s.replace(COLON_TRACE, ` ${TRACE}. `); // iz kalır: yalnız etiket kalan yan cümle düşsün
    s = gatherSideSentences(s).replaceAll(TRACE, " ");
  }

  s = s
    .replace(/[`*_~\\]+/g, " ")
    .replace(/\(\s*[,;:.\-–—]*\s*\)|\[\s*[,;:.]*\s*\]/g, " ") // boş kalan parantez
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?…)])/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/([,;:])(?:\s*[,;:])+/g, "$1") // ", ," → ","
    .replace(/[,;:\-–—]+\s*([.!?…])/g, "$1") // ", ." → "."
    .replace(/([.!?…])(?:\s*[.,;:])+/g, "$1")
    .replace(/(^|[.!?…]\s)[,;:.\-–—\s]+/g, "$1") // cümle başında kalan noktalama
    .trim();
  const words = s.toLocaleLowerCase("tr").match(/\p{L}+/gu) ?? [];
  const onlyLabel = words.length > 0 && words.every((w) => LABEL.has(w));
  // "Dosya yolu:" gibi, arkasından okunmayan bir şey gelecek etiket (akışta ayrı parça gelir).
  if (onlyLabel && /:$/.test(s)) return "";
  if (!/[\p{L}\p{N}]/u.test(s)) return "";
  if (!output) return s;
  s = s
    .replace(/\s*[-–—]+$/, "")
    .replace(/[:;]$/, ".")
    .trim();
  if (wordSay(s) < 2 && !/\p{N}/u.test(s)) return "";
  if (onlyLabel) return "";
  return s;
}
