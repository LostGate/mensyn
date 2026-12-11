// Takılı izin istemi (Toplantı sayfası): çalışan terminalinde Claude Code'un "Do you want to proceed?"
// istemi ekrandan okunur; başlık (ör. "Bash command"), komut/dosya satırları, soru ve numaralı
// seçenekler ayrıştırılır. Kullanıcı terminale girmeden ne istendiğini okur, seçeneği sayfadan verir
// (seçenek numarası terminale tuş olarak gider; Esc reddeder).
import headlessPkg from "@xterm/headless";
import WebSocket from "ws";
import type { TeamPending } from "@workspace/db";

// CommonJS paket: adlandırılmış dışa aktarım yok (terminals.ts ile aynı).
const HeadlessTerminal = headlessPkg.Terminal;

export type PermissionPrompt = Extract<TeamPending, { kind: "izin" }>;

/** Gövdede tutulan en fazla satır ve satır başına karakter (diff kutusu uzun olabilir). */
const BODY_LINE_MAX = 18;
const LINE_MAX = 300;

const SEPARATOR = /^[\s─━╌┄]*$/;
// Seçenek satırı: istemde girinti en çok birkaç boşluk (araç çıktısı ve ajan metni daha içeride).
const OPTION = /^\s{0,4}(?:❯\s*)?(\d)\.\s+(.+?)\s*$/;
const QUESTION = /^\s{0,3}Do you want to /i;
const SUB_INFO = /\bEsc to cancel\b/i;
/** Kesikli iç çizgi (2.1.334: komut kutusunun üstü ve altı); gövdeye girmez. */
const DASHED = /^\s*[╌┄]{20,}\s*$/;
/** Düz çerçeve çizgisi; alt kenarda oturum adı gömülü olabilir ("──── calisan2 ─"). */
const PLAIN_LINE = /^\s*[─━]{20,}(?:\s\S.*)?$/;
/**
 * Giriş kutusu ("❯ …") ya da durum satırı ("⏵⏵ auto mode on", "? for shortcuts"). İstem açıkken
 * Claude Code bunları çizmez: istemin altında görünüyorsa "istem" konuşmadaki bir metindir.
 */
const PROMPT_OUTSIDE =
  /^\s*❯|^\s*(?:⏸|⏵⏵)\s|\bmode on\b|\? for shortcuts|\besc to interrupt\b|\bfor agents\b/;
/** İstemin altında kalabilecek en çok dolu satır (sarılmış ipucu + alt kenar). */
const SUB_LINE_MAX = 4;

function isSeparator(line: string): boolean {
  return SEPARATOR.test(line) && (line.match(/[─━╌┄]/g)?.length ?? 0) >= 20;
}

/**
 * `bas`tan ekranın sonuna dek yalnız istemin kendi kuyruğu (ipucu, alt kenar) var mı. Giriş kutusu
 * ya da durum satırı varsa, ya da kuyruk uzunsa hayır: istem ekranın dibinde değildir.
 */
function underEmpty(lines: readonly string[], head: number): boolean {
  const full = lines.slice(head).filter((l) => l.trim());
  return full.length <= SUB_LINE_MAX && !full.some((l) => PROMPT_OUTSIDE.test(l));
}

// Bekletilen oturumlar arası mesaj istemi (Claude Code 2.1.332; metinler exe'den, 2026-11-26).
export const HELD_TITLE = "Held message from another session";
const HELD_FORWARD = /^Deliver this message to Claude/;
const HELD_REJECT = /^Deny\s+[—-]\s+drop it/;
/** "ctrl+x a to always deliver ›": varsayılan kısayol; yalnız bu tuşla "Her zaman ilet" verilir. */
const HELD_ALWAYS = /\bctrl\+x a to always deliver\b/;
/** Çerçeve kenarları ve seçim imleci satırdan ayıklanır. */
const borderless = (l: string) =>
  l
    .replace(/^[\s│┃|]+/, "")
    .replace(/[\s│┃|]+$/, "")
    .replace(/^❯\s*/, "")
    .trim();

/**
 * Bekletilen mesaj istemi: gönderen ve mesaj gövdesi; seçenekler numarasız olduğundan sabit
 * numaralar verilir (1 ilet, 2 reddet, 3 her zaman ilet — yalnız kısayol ipucu ekrandaysa).
 * Seçenekler satır başında (çerçeve ve imleç dışında) ve ekranın dibinde olmalıdır.
 */
function extractHeld(lines: string[]): PermissionPrompt | null {
  const forward = lines.findLastIndex((l) => HELD_FORWARD.test(borderless(l)));
  const reject = lines.findLastIndex((l) => HELD_REJECT.test(borderless(l)));
  if (forward < 0 || reject < 0 || Math.abs(forward - reject) > 2) return null;
  if (!underEmpty(lines, Math.max(forward, reject) + 1)) return null;
  const firstOption = Math.min(forward, reject);
  const head = Math.max(
    0,
    lines.slice(0, firstOption).findLastIndex((l) => l.includes(HELD_TITLE)),
  );
  const block = lines.slice(head, firstOption).map(borderless);
  let sender = "";
  for (const l of block) {
    const m = /^(?:Another Claude session sent a message: from|From)\s+(.+)$/.exec(l);
    if (m) {
      sender = m[1]!.trim();
      break;
    }
  }
  const headBody = block.findIndex((l) =>
    /^Message body \(this is what will be delivered\):/.test(l),
  );
  const message = (headBody >= 0 ? block.slice(headBody + 1) : [])
    .map((l) => l.replace(/^[╭╰─┌└]+.*$/, "").replace(/^[│┃]\s?|\s?[│┃]$/g, ""))
    .map((l) => l.trim())
    .filter(Boolean);
  const body = [sender ? `from ${sender}` : "", ...message]
    .filter(Boolean)
    .slice(0, BODY_LINE_MAX)
    .map((l) => (l.length > LINE_MAX ? `${l.slice(0, LINE_MAX - 1)}…` : l));
  const options: PermissionPrompt["options"] = [
    { no: 1, text: "Deliver this message to Claude" },
    { no: 2, text: "Deny — drop it and tell the sender it was declined" },
  ];
  if (lines.slice(firstOption).some((l) => HELD_ALWAYS.test(l)))
    options.push({ no: 3, text: "Always deliver in this session" });
  return {
    kind: "izin",
    variant: "bekletilen-mesaj",
    title: HELD_TITLE,
    body: body,
    question: "",
    options: options,
  };
}

/**
 * Ekran metninden izin istemi; istem yoksa null. Yalnız gerçek istem çerçevesi sayılır (2026-12-03):
 * istem ekranın dibindedir, giriş kutusunun yerini alır ve "Esc to cancel" ipucuyla biter. Ajanın
 * cevabında ya da araç çıktısında geçen "Do you want to proceed? ❯ 1. Yes" metni istem değildir
 * (altında giriş kutusu ve durum satırı durur).
 */
export function extractPermissionPrompt(screen: string): PermissionPrompt | null {
  const lines = screen.split(/\r?\n/).map((l) => l.replace(/\s+$/, ""));
  const held = extractHeld(lines);
  if (held) return held;
  const sub = lines.findLastIndex((l) => SUB_INFO.test(l));
  // Soru kartının (AskUserQuestion) ipucu da "Esc to cancel" içerir; o ayrı okunur.
  if (sub < 0 || /Enter to select/i.test(lines[sub]!) || !underEmpty(lines, sub + 1)) return null;
  // Çerçevenin üst kenarı: ipucunun üstündeki en yakın düz çizgi.
  let upper = -1;
  for (let i = sub - 1; i >= 0; i--) {
    if (PLAIN_LINE.test(lines[i]!)) {
      upper = i;
      break;
    }
  }
  let questionNo = -1;
  for (let i = sub - 1; i > upper; i--) {
    if (QUESTION.test(lines[i]!)) {
      questionNo = i;
      break;
    }
  }
  // Soru satırı yoksa ilk seçenek ("❯ 1. Yes") aranır.
  let firstOption = questionNo + 1;
  if (questionNo < 0) {
    firstOption = lines.findIndex(
      (l, i) => i > upper && i < sub && /^\s{0,4}(?:❯\s*)?1\.\s+Yes\b/.test(l),
    );
    if (firstOption < 0) return null;
  }
  const options: PermissionPrompt["options"] = [];
  let cursor = 0;
  for (let i = firstOption; i < sub; i++) {
    const l = lines[i]!;
    if (isSeparator(l)) break;
    const m = OPTION.exec(l);
    if (m) {
      // Numaralar 1'den sırayla gider; sırayı bozan satır seçenek değildir.
      if (Number(m[1]) !== options.length + 1) break;
      if (/^\s*❯/.test(l)) cursor++;
      options.push({ no: Number(m[1]), text: m[2]! });
    } else if (l.trim() && options.length) {
      // Sarılmış seçenek satırı: öncekine eklenir.
      const last = options.at(-1)!;
      last.text = `${last.text} ${l.trim()}`;
    } else if (!l.trim() && options.length) break;
  }
  // Gerçek istemde en az iki seçenek ve tam bir seçim imleci olur.
  if (options.length < 2 || cursor !== 1) return null;
  const question = questionNo >= 0 ? lines[questionNo]!.trim() : "";
  // Üst kenardan soruya: ilk dolu satır başlık, gerisi gövde. Claude Code'un ipucu satırı
  // ("Tip: auto mode handles…") ve kesikli iç çizgiler istemin parçası değildir.
  const block = lines
    .slice(upper + 1, questionNo >= 0 ? questionNo : firstOption)
    .filter((l) => l.trim() && !/^\s*Tip:/i.test(l) && !DASHED.test(l));
  const title = block.shift()?.trim() ?? "";
  const body = block
    .map((l) => l.replace(/^ {1,3}/, ""))
    .slice(0, BODY_LINE_MAX)
    .map((l) => (l.length > LINE_MAX ? `${l.slice(0, LINE_MAX - 1)}…` : l));
  return { kind: "izin", title: title, body: body, question: question, options: options };
}

/** Ekranda insan onayı bekleyen gerçek bir izin istemi var mı (ayrıştırılabilen çerçeve). */
export function permissionPromptExists(screen: string): boolean {
  return extractPermissionPrompt(screen) !== null;
}

/**
 * Terminal sunucusuna kısa bir pencere olarak bağlanıp ekranın görünen satırlarını okur (bağlanan
 * pencereye önce boyut ve ekran görüntüsü gelir). Boyut bildirilmez: terminalin boyutu değişmez.
 */
export function readScreen(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 3000,
): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    let size = { cols: 120, rows: 32 };
    const ws = new WebSocket(url, { headers });
    const finish = (result: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(time);
      try {
        ws.close();
      } catch {
        // zaten kapalı
      }
      resolve(result);
    };
    const time = setTimeout(() => finish(null), timeoutMs);
    ws.on("message", (data) => {
      let m: { t?: string; c?: number; r?: number; d?: string };
      try {
        m = JSON.parse(String(data)) as typeof m;
      } catch {
        return;
      }
      if (m.t === "boyut" && m.c && m.r) size = { cols: m.c, rows: m.r };
      else if (m.t === "o" && typeof m.d === "string") {
        const screen = new HeadlessTerminal({ ...size, scrollback: 2000, allowProposedApi: true });
        screen.write(m.d, () => {
          const buf = screen.buffer.active;
          const lines: string[] = [];
          for (let i = buf.baseY; i < buf.baseY + size.rows; i++)
            lines.push(buf.getLine(i)?.translateToString(true) ?? "");
          screen.dispose();
          finish(lines.join("\n"));
        });
      }
    });
    ws.on("error", () => finish(null));
    ws.on("close", () => finish(null));
  });
}

export type ScreenSurvey = Extract<TeamPending, { kind: "ekran-anket" }>;

const SURVEY_OPTION = /^\s*(?:❯\s*)?(\d)\.\s+(?:\[([ ✔✓x×])\]\s+)?(.+?)\s*$/;
const OTHER = /^type something\.?$/i;

/** Süren turun gösterge satırı: "· Crafting… (1s · thinking)", "✻ Skedaddling… (5m 1s · ↓ 993 tokens)". */
// Yalın ("✻ Ebbing…") ve kanca sürerken ("✻ Ebbing… (running PreToolUse hook · 3s · …)") biçimi de.
const TURN_INDICATOR = /^\s*[·✢✳✶✻✽*]\s+\S[^…]*…\s*(?:\(|$)/;

/**
 * Ekranda Claude Code'un turu sürüyor mu: alt bilgide "esc to interrupt" ya da gösterge satırı
 * (Claude Code 2.1.332). Biten turun özeti ("✻ Cooked for 6s · done 7:36 PM") sayılmaz.
 */
export function screenRunning(screen: string): boolean {
  const last = screen
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(-8);
  return last.some((l) => /\besc to interrupt\b/.test(l) || TURN_INDICATOR.test(l));
}

/**
 * Terminaldeki soru kartı (AskUserQuestion) ekrandan; kart yoksa null. Alt satırda "Enter to select"
 * (soru) ya da "Ready to submit your answers?" (gözden geçirme) olur; izin istemi değildir.
 */
export function extractQuestionCard(screen: string): ScreenSurvey | null {
  const lines = screen.split(/\r?\n/).map((l) => l.replace(/\s+$/, ""));
  if (lines.some((l) => QUESTION.test(l))) return null;
  const subNo = lines.findLastIndex(
    (l) => /Enter to select/i.test(l) || /Ready to submit your answers\?/i.test(l),
  );
  if (
    subNo < 0 ||
    !lines
      .slice(subNo)
      .concat(lines)
      .some((l) => /Esc to cancel|Cancel/i.test(l))
  )
    return null;
  // Kartın başı: alttan yukarı, sekme satırını (☐/☒) da içeren bloğun üstündeki ayıraç.
  let head = -1;
  for (let i = subNo; i >= 0; i--) {
    if (/[☐☒]/.test(lines[i]!)) {
      head = i;
      break;
    }
  }
  if (head < 0) return null;
  const tabLine = lines[head]!;
  const tabs = [...tabLine.matchAll(/([☐☒])\s+(.+?)(?=\s{2,}|\s*[☐☒✔→]|$)/g)].map((m) => ({
    title: m[2]!.trim(),
    answered: m[1] === "☒",
  }));
  const block = lines.slice(head + 1, subNo + 1);
  // Gözden geçirme ekranı.
  const reviewNo = block.findIndex((l) => /Review your answers/i.test(l));
  if (reviewNo >= 0) {
    const lastNo = block.findIndex((l) => /Ready to submit/i.test(l));
    const inner = block
      .slice(reviewNo + 1, lastNo < 0 ? undefined : lastNo)
      .filter((l) => l.trim());
    const warning = inner.find((l) => /^\s*⚠/.test(l))?.replace(/^\s*⚠\s*/, "");
    const line: string[] = [];
    for (const l of inner) {
      if (/^\s*⚠/.test(l)) continue;
      const question = /^\s*●\s*(.+)$/.exec(l);
      const answer = /^\s*→\s*(.+)$/.exec(l);
      if (question) line.push(question[1]!.trim());
      else if (answer && line.length) line[line.length - 1] += ` → ${answer[1]!.trim()}`;
    }
    return {
      kind: "ekran-anket",
      tabs: tabs,
      question: null,
      review: { lines: line, ...(warning ? { warning: warning } : {}) },
    };
  }
  const firstOption = block.findIndex((l) => SURVEY_OPTION.test(l));
  if (firstOption < 0) return null;
  const text = block
    .slice(0, firstOption)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ");
  const options: NonNullable<ScreenSurvey["question"]>["options"] = [];
  let otherNo: number | null = null;
  let multi = false;
  for (const l of block.slice(firstOption)) {
    if (isSeparator(l)) break;
    const m = SURVEY_OPTION.exec(l);
    if (m) {
      const no = Number(m[1]);
      const label = m[3]!.trim();
      if (m[2] !== undefined) multi = true;
      if (OTHER.test(label)) {
        otherNo = no;
        continue;
      }
      if (/^chat about this$/i.test(label)) continue;
      options.push({
        no,
        label: label,
        description: "",
        ...(m[2] !== undefined ? { marked: m[2] !== " " } : {}),
      });
    } else if (l.trim() && !/^\s*Submit$/i.test(l) && options.length && otherNo === null) {
      const last = options.at(-1)!;
      last.description = [last.description, l.trim()].filter(Boolean).join(" ");
    }
  }
  if (!options.length) return null;
  // Tek sorulu kartta sekme satırı yalnız başlıktır ("☐ Renk"): sekme listesi boş kalır.
  const active = tabs.length > 1 || multi ? tabs : [];
  return {
    kind: "ekran-anket",
    tabs: active,
    question: {
      text: text,
      title: tabs.find((s) => !s.answered)?.title ?? tabs[0]?.title ?? "",
      multi: multi,
      options: options,
      otherNo: otherNo,
    },
  };
}

/**
 * Soru kartını ekrandan izler (terminal sunucusu, 2026-10-30). Kart cevaplanana dek konuşma kaydında
 * yoktur; ekran yalnız yeni çıktı gelince yeniden taranır, sessizlik beklenmez: kart, çizildiği çıktıdan
 * sonraki ilk durumda görünür. İlk görüldüğü an kartın zamanıdır (seçenekte gezinmek değiştirmez).
 */
export class QuestionCardWatcher {
  private scanned = 0;
  private kart: ScreenSurvey | null = null;
  private ilk: string | null = null;

  /** `cikti`: terminalin son çıktı anı (ms; hiç yoksa 0, ekran okunmaz). */
  oku(
    output: number,
    screen: () => string,
    now: number,
  ): { kart: ScreenSurvey; time: string } | null {
    if (output !== this.scanned) {
      this.scanned = output;
      this.kart = extractQuestionCard(screen());
      this.ilk = this.kart ? (this.ilk ?? new Date(now).toISOString()) : null;
    }
    return this.kart && this.ilk ? { kart: this.kart, time: this.ilk } : null;
  }

  sifirla(): void {
    this.scanned = 0;
    this.kart = null;
    this.ilk = null;
  }
}
