// Sesli mod: akan asistan metnini cümle sınırlarında böler ve seslendirmeye uygun düz metne çevirir.
// Kod blokları (```) okunmaz; tablo satırları atlanır; markdown işaretleri temizlenir; yol, adres, SHA,
// parça kodu ve semboller ayıklanır (ayikla.ts); "Kaynaklar" / "Ekran notu" bölümü seslendirilmez.

import { isSectionStart, extractUnreadables } from "./strip-unreadable";
import { address } from "@workspace/shared";

/** Koordinatörün "konuşma bitti" işareti: seslendirilmez, sohbette gösterilmez. */
export const CLOSE_MARKER = "[[sesli-kapat]]";
export const deleteCloseMark = (s: string) => s.replaceAll(CLOSE_MARKER, "");

/**
 * Koordinatörün "bu söz bana değildi" işareti (yarım cümle, başkasıyla konuşma, arka plan sesi):
 * cevap yalnız bu işaretse seslendirilmez ve sohbette gösterilmez.
 */
export const SILENT_MARKER = "[[sesli-sessiz]]";
export const deleteSilentMark = (s: string) => s.replaceAll(SILENT_MARKER, "");

/**
 * Koordinatörün sesli bildirimi: sesli mod açıkken çalışan ya da sistem mesajına verdiği cevapta
 * Kullanıcıya söylenecek tek kısa cümle. Yalnız bu cümle seslendirilir; işaret sohbette görünmez.
 */
export const NOTIFY_PREFIX = "[[sesli-bildir:";
const NOTIFY_PATTERN = /\[\[sesli-bildir:\s*([^\]]*?)\s*\]\]/g;

/** Metindeki bildirim işaretlerini ayıklar: işaretsiz metin ve (boş olmayan) bildirim cümleleri. */
export function extractNotifications(text: string): { metin: string; notifications: string[] } {
  if (!text.includes(NOTIFY_PREFIX)) return { metin: text, notifications: [] };
  const notifications: string[] = [];
  const clean = text.replace(NOTIFY_PATTERN, (_, c: string) => {
    const sentence = c.replace(/\s+/g, " ").trim();
    if (sentence) notifications.push(sentence);
    return "";
  });
  return { metin: clean.trimEnd(), notifications: notifications };
}

/** Cevap yalnız sessiz işaretinden mi oluşuyor (boşluklar hariç)? */
export function isSilentAnswer(text: string): boolean {
  return text.includes(SILENT_MARKER) && deleteSilentMark(text).trim() === "";
}

/**
 * Akan cevap hâlâ sessiz işaretine dönüşebilir mi (boş ya da işaretin başı, ör. "[[sesli-")?
 * Bu sürece metin sohbete ve seslendirmeye bırakılmaz; işaret yarım görünüp kaybolmasın.
 */
export function maySilent(text: string): boolean {
  const t = text.trimStart();
  return SILENT_MARKER.startsWith(t) || isSilentAnswer(t);
}

/** Markdown satırını seslendirilecek düz metne çevirir; okunmayacaksa boş döner. */
export function voiceText(md: string): string {
  const lines: string[] = [];
  const clean = deleteSilentMark(deleteCloseMark(extractNotifications(md).metin)).replace(
    /```[\s\S]*?(?:```|$)/g,
    "\n``\n",
  ); // kod bloğu (iz bırakır: cümle toparlanır)
  for (const line of clean.split(/\r?\n/)) {
    const s = line.trim();
    if (isSectionStart(s)) break; // Kaynaklar / Ekran notu: sonrası ekranda kalır
    if (!s || /^\|.*\|$/.test(s) || /^[-:| ]+$/.test(s)) continue; // tablo, ayraç
    lines.push(
      s
        .replace(/^#{1,6}\s+/, "")
        .replace(/^>\s?/, "")
        .replace(/^[-*+]\s+/, "")
        .replace(/^\d+[.)]\s+/, ""),
    );
  }
  return extractUnreadables(
    lines
      .join(" ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/<[^>\s][^>]*>/g, "")
      .replace(/`[^`]*`/g, " `` ") // satır içi kod okunmaz (iz bırakır: cümle toparlanır)
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,!?;:]|$)/g, "$1$2"),
  );
}

/** Cümle sonu: nokta/ünlem/soru/üç nokta, noktalı virgül ya da iki nokta + boşluk; satır sonu. */
const LIMIT = /[.!?…;:]+["')\]]*(?=\s)|\n/g;
/** Sınırı gelmemiş parça bu kadar uzarsa son virgülden bölünür (ilk ses erken başlasın). */
const COMMA_THRESHOLD = 60;
const COMMA_MIN = 25;
/** İlk parça: ilk virgülde (en az bu kadar karakterse) ya da bu uzunlukta sözcük sınırında. */
const FIRST_COMMA_MIN = 12;
const FIRST_PART = 40;

/**
 * Akan metni cümlelere böler. `ekle` tamamlanan cümleleri, `bitir` kalan parçayı verir.
 * Kod bloğu içi atlanır (açılış ve kapanış ``` parça sınırına düşse de).
 */
export class SentenceSplitter {
  private buffer = "";
  private inCode = false;
  /** Henüz hiç parça verilmedi: ilk ses erken başlasın diye daha kısa bölünür. */
  private ilk = true;
  /** Ekran bölümüne ("Kaynaklar", "Ekran notu") girildi: cevap bitene dek seslendirilmez. */
  private inSection = false;

  /** Parçayı seslendirilecek düz metne çevirip `out`a ekler; ekran bölümünü atlar. */
  private ver(part: string, out: string[]): void {
    if (this.inSection) return;
    if (isSectionStart(part)) {
      this.inSection = true;
      return;
    }
    const clean = voiceText(part);
    if (clean) out.push(clean);
  }

  ekle(part: string): string[] {
    this.buffer += part;
    const out: string[] = [];
    for (;;) {
      const cit = this.buffer.indexOf("```");
      if (this.inCode) {
        if (cit < 0) {
          // Yarım kalmış kapanış işareti için son iki karakter tutulur.
          this.buffer = this.buffer.slice(-2);
          return out;
        }
        this.buffer = this.buffer.slice(cit + 3).replace(/^[^\n]*\n?/, "");
        this.inCode = false;
        continue;
      }
      if (cit >= 0) {
        this.sentences(this.buffer.slice(0, cit), true, out);
        this.buffer = this.buffer.slice(cit + 3);
        this.inCode = true;
        continue;
      }
      // Sonda yarım bir ``` olabilir: o kısım bekletilir.
      const wait = /`{1,2}$/.exec(this.buffer)?.[0].length ?? 0;
      const toProcess = this.buffer.slice(0, this.buffer.length - wait);
      const remaining = this.sentences(toProcess, false, out);
      this.buffer = remaining + this.buffer.slice(this.buffer.length - wait);
      return out;
    }
  }

  bitir(): string[] {
    const out: string[] = [];
    if (!this.inCode) this.sentences(this.buffer, true, out);
    this.buffer = "";
    this.inCode = false;
    this.inSection = false;
    return out;
  }

  /** Tamamlanan cümleleri `out`a ekler; `hepsi` değilse sınırı gelmemiş kısmı döndürür. */
  private sentences(text: string, all: boolean, out: string[]): string {
    let bas = 0;
    for (const m of text.matchAll(LIMIT)) {
      const son = m.index + m[0].length;
      this.ver(text.slice(bas, son), out);
      bas = son;
    }
    let remaining = text.slice(bas);
    if (!all && this.ilk && out.length === 0) {
      const comma = remaining.indexOf(", ");
      let kes = comma >= FIRST_COMMA_MIN ? comma + 1 : -1;
      if (kes < 0 && remaining.length >= FIRST_PART) kes = remaining.lastIndexOf(" ", FIRST_PART);
      if (kes > 0) {
        this.ver(remaining.slice(0, kes), out);
        remaining = remaining.slice(kes).trimStart();
      }
    }
    if (!all && remaining.length >= COMMA_THRESHOLD) {
      const comma = remaining.lastIndexOf(", ");
      if (comma >= COMMA_MIN) {
        this.ver(remaining.slice(0, comma + 1), out);
        remaining = remaining.slice(comma + 2);
      }
    }
    if (!all) {
      if (out.length) this.ilk = false;
      return remaining;
    }
    this.ver(remaining, out);
    if (out.length) this.ilk = false;
    return "";
  }
}

/** Tek başına söylenen kapatma komutu: koordinatöre gitmeden modu kapatır. */
export function isCloseCommand(text: string): boolean {
  const t = text
    .toLocaleLowerCase("tr")
    .replace(/[^\p{L}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return /^(tamam |peki |evet |hadi |şimdilik )?(kapat|kapatabilirsin|kapatır mısın|kapat artık|konuşmayı kapat|konuşma modunu kapat|sesli modu kapat|bu kadar|görüşürüz|hoşça kal)( lütfen)?$/.test(
    t,
  );
}

/**
 * Tek başına söylenen durdurma komutu ("dur", "iptal"): koordinatörün süren işi yalnız bununla kesilir.
 * Diğer araya girmeler süren işi bozmaz, yeni söz tura eklenir.
 */
export function isStopCommand(text: string): boolean {
  const t = text
    .toLocaleLowerCase("tr")
    .replace(/[^\p{L}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return /^(tamam |hayır |hayir |bir )?(dur|dur dur|durdur|durur musun|bekle dur|iptal|iptal et|vazgeç|vazgeçtim|işi durdur|hepsini durdur|her şeyi durdur)( lütfen)?$/.test(
    t,
  );
}

/** Onay ve bekleme kalıpları: ön cevapla aynı şeyi söyleyen açılışı tanımak için. */
const approvalWords = (): Set<string> =>
  new Set(
    (
      "tamam peki anladım anladim hemen olur tabii tabi elbette evet harika güzel süper " +
      "bakıyorum bakalım kontrol ediyorum ediyorum hallediyorum sorun yok bir saniye şimdi " +
      "{hitap} hmm hm tamamdır anlaşıldı " +
      "okay ok sure got it right alright yes on it checking one second moment"
    )
      .replace("{hitap}", address().toLocaleLowerCase("tr"))
      .split(" "),
  );

const words = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/**
 * Asıl cevabın açılış parçası, çalınmış ön cevabı tekrar mı ediyor? Yalnızca onay kalıplarından
 * oluşuyorsa ya da sözcüklerinin çoğu ön cevapta geçiyorsa tekrar sayılır (seslendirilmez).
 */
export function isEarlyReplyRepeat(part: string, earlyReply: string): boolean {
  const p = words(part);
  if (p.length === 0) return true;
  const approval = approvalWords();
  if (p.every((w) => approval.has(w))) return true;
  const o = new Set(words(earlyReply));
  return p.filter((w) => o.has(w)).length / p.length >= 0.6;
}

/** Ön cevap çalındıysa koordinatöre eklenen not: aynı şeyi tekrar etmesin. */
export function earlyReplyNote(earlyReply: string): string {
  return (
    `<sesli-mod>The user was already told "${earlyReply}"; do not start your reply with an acknowledgement or ` +
    "greeting word, go straight to the content.</sesli-mod>"
  );
}

/**
 * Sözün yönelimi (kod kararı, modele bırakılmaz). `pencere`: takip penceresinde başladı (asistanın
 * son sesinden ya da modun açılışından kısa süre sonra). `disi`: değil; yalnız açıkça hitap ediyorsa
 * cevaplanır, emin olunmazsa sessiz geçer.
 */
export type Orientation = "pencere" | "disi";

/** Pencere bilgisi istemciden gelir; gelmezse içinde sayılır. */
export function findOrientation(window: boolean): Orientation {
  return window ? "pencere" : "disi";
}

/** Sesli moddaki mesaja eklenen gizli talimatın ortak kısmı (sohbette görünmez). */
const voiceModeCommon = (): string =>
  "Your reply and the messages you send to the workers must always be in the language " +
  address() +
  " speaks and writes in (code names and terms may stay as they are). This message came from " +
  "spoken conversation; your reply will be read aloud. Answer in spoken style: usually with a single " +
  "short sentence (e.g. 'Done, sir.' / 'Tamamdır efendim, oldu.'); only if the question really needs an " +
  "explanation use at most two sentences and write the detail on the screen. Do not use Markdown, code, " +
  "tables, lists or links. If you are going to use a tool, look something up or hand work to someone, " +
  "first say in one short sentence what you are doing, then call the tool; say the result briefly too. " +
  "If you need to ask a question, use the AskUserQuestion card; do not read the card, say the question " +
  "in one short sentence (the options are on the screen). If details are needed, write them into a " +
  "file or a separate message and say only a short summary aloud. " +
  'If the user shows they have finished talking (thanks and a closing, "okay that\'s all", ' +
  '"you can close", a goodbye) or the topic is closed, add [[sesli-kapat]] at the very end of your reply. ' +
  "The microphone stays open and speech not meant for you may come in: if the speech is not addressed " +
  "to you (talking to someone else, talking to themselves, background sound, television) or is " +
  "meaningless (a half-finished sentence, a few unconnected words), your reply must be only " +
  "[[sesli-sessiz]]: write nothing else, call no tool, do nothing. " +
  "While voice mode stays on, if your reply to a message from a worker or the system contains a result " +
  "to tell " +
  address() +
  " (task finished, a problem came up, a decision is needed), add one short " +
  "sentence [[sesli-bildir: …]] at the very end of your reply, in the language " +
  address() +
  " speaks " +
  "(e.g. [[sesli-bildir: The inventory task is finished, sir.]] / [[sesli-bildir: Envanter işi bitti efendim.]]); " +
  "only that sentence is read aloud. Do not use this marker for intermediate states, internal " +
  "messages, or in your reply to this spoken speech. ";

/**
 * Sesli mod açıkken sistem bildirimine eklenen gizli not (çalışan mesajına not eklenemez; onlar için
 * kural sesli mod talimatında): cevapta kullanıcıya söylenecek sonuç varsa tek kısa bildirim cümlesi.
 */
export const voiceNotificationNote = (): string =>
  "<sesli-mod>Voice mode is on. If your reply to this message contains a result to tell " +
  address() +
  ", " +
  "add one short sentence [[sesli-bildir: …]] at the very end of your reply, in the language " +
  address() +
  " speaks; only that sentence is read aloud, the full text stays on the screen. If there is nothing to " +
  "say (intermediate state, internal message), do not add it.</sesli-mod>";

/** Yönelime göre son kısım: pencere bilgisi istemcide/sunucuda kesinleşir, model yalnız uygular. */
const ORIENTATION_NOTE: Record<Orientation, string> = {
  pencere:
    "Follow-up window: inside. This speech came right after your last reply (or right after voice " +
    'mode was opened) and was most likely addressed to you. Short but meaningful speech ("yes", "go on", ' +
    '"okay", an answer to a question) counts as addressed to you, answer it normally. If you are not sure ' +
    "and the speech looks like a continuation of the earlier conversation, answer.",
  disi:
    "Follow-up window: outside. This speech came a long time after your last reply; " +
    "most likely someone else in the room is being talked to. Answer only if it clearly addresses " +
    'you: it calls you "coordinator" or "assistant" or clearly asks you for something (e.g. "give the ' +
    'workers this", "take a look at what is on the team"). Looking like a continuation of the earlier ' +
    'conversation is not enough: for short speech such as "yes", "okay" and for any speech that may ' +
    'also have been said to someone else (e.g. "you got bored, as far as I understand") your reply must be only [[sesli-sessiz]]. ' +
    "If you are not sure, stay silent: your reply is only [[sesli-sessiz]].",
};

/** Sesli moddaki mesaja eklenen gizli talimat (sohbette görünmez). */
export function voiceModeInstruction(y: Orientation): string {
  return `<sesli-mod yonelim="${y}">${voiceModeCommon()}${ORIENTATION_NOTE[y]}</sesli-mod>`;
}
