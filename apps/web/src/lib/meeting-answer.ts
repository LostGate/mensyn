// Toplantı sayfasından verilen cevabın ilgili oturuma ulaşması.
//  - Çalışan terminali (Claude Code TUI): cevap, terminale tuş olarak yazılır. Tuş planı Claude Code
//    2.1.283'te ölçüldü (2026-10-30, veri/gecici/toplanti/pty-deneme.mjs):
//      izin istemi: seçenek numarası seçer ("1" = Yes), Esc reddeder
//      soru kartı, tek seçim: seçenek numarası seçer ve sonraki soruya geçer (tek soruysa gönderir);
//        "Diğer": son seçeneğin bir fazlası ("Type something") + metin + Enter
//      soru kartı, çoklu seçim: numaralar işaretler, Tab sonraki sekmeye geçer
//      birden çok soru ya da çoklu seçim: sonda "Review your answers" ekranı, "1" gönderir
//      düz metin soru: metin istem satırına yazılır, Enter ayrı basılır
//  - Koordinatör (SDK oturumu): sohbet ws'sine soru_cevap / izin_cevap / gonder.
// Gönderim sunucudan yapılır (yerel köken; telefondan da çalışır). Tuştan önce bekleyenin hâlâ aynı
// olduğu ekip etkinliğinden doğrulanır: kalkmış istemde "1" terminale metin olarak düşmesin.
import type { ChatClientMessage } from "@workspace/shared";
import WebSocket from "ws";
import type { TeamSurveyQuestion, TeamScreenSurvey } from "@workspace/db";
import type { SurveyAnswer } from "./meeting-survey";
import { helperLibText } from "./strings-lib";

const singleLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

/** Terminale giden tuş ya da tuşlar arası ek bekleme (TUI'nin yeni ekranı kurması için). */
export type Key = string | { waitingMs: number };

const UP = "\x1b[A";
const DOWN = "\x1b[B";
/** Claude Code'un yeni açılan seçim ekranında girdiyi yok saydığı süre (2.1.332: 700 ms) + pay. */
const SCREEN_SETTLING_MS = 1200;

/**
 * İzin istemi: seçenek numarası; ret Esc.
 *
 * Bekletilen oturumlar arası mesaj istemi (2.1.332, "Held message from another session") numarasız
 * bir seçim listesidir: numara tuşları kapalı, odak "Deny" üzerinde başlar, liste sarmaz. Tuş planı
 * 2.1.332 exe'sinin istem kodundan çıkarıldı (2026-11-26):
 *   1 ilet: ↑ (odağı başa alır) ↓ Enter → "Deliver this message to Claude"
 *   2 reddet: Esc (iptal; Claude Code reddetme sayar)
 *   3 her zaman ilet: Ctrl+X a → "Always deliver held messages?" ekranı (odak "No, go back"),
 *     ekran otursun, ↓ → "Yes, in this session, …", Enter. Bu mesaj da iletilir; oturumun sonraki
 *     mesajları beklemeden gelir.
 */
export function permissionKeys(selection: number | "ret", variety?: "bekletilen-mesaj"): Key[] {
  if (selection === "ret") return ["\x1b"];
  if (variety !== "bekletilen-mesaj") return [String(selection)];
  if (selection === 1) return [UP, DOWN, "\r"];
  if (selection === 2) return ["\x1b"];
  if (selection === 3)
    return ["\x18", "a", { waitingMs: SCREEN_SETTLING_MS }, DOWN, { waitingMs: 600 }, "\r"];
  throw new Error(helperLibText.invalidOption);
}

/** Düz metin cevap: metin, sonra ayrı Enter. */
export function textKeys(text: string): string[] {
  return [singleLine(text), "\r"];
}

/**
 * Soru kartı cevabının tuşları. Geçersiz cevapta (seçimsiz soru, sınır dışı sıra, çoklu seçimde
 * serbest metin) hata fırlatır.
 */
export function surveyKeys(questions: TeamSurveyQuestion[], answers: SurveyAnswer[] | null): string[] {
  // Atla: soru kartı Esc ile kapanır (Claude Code turu keser; çalışan kendi önerisiyle sürdürmez).
  if (answers === null) return [""];
  if (!questions.length || answers.length !== questions.length)
    throw new Error("Every question needs an answer");
  const keys: string[] = [];
  questions.forEach((s, i) => {
    const c = answers[i]!;
    const n = s.options.length;
    const other = c.other ? singleLine(c.other) : "";
    if (c.selected.some((x) => !Number.isInteger(x) || x < 0 || x >= n))
      throw new Error(helperLibText.invalidOption);
    if (s.multi) {
      if (other) throw new Error(helperLibText.multiFree);
      if (!c.selected.length) throw new Error(helperLibText.selectionPerQuestion);
      for (const x of [...new Set(c.selected)].sort((a, b) => a - b)) keys.push(String(x + 1));
      keys.push("\t");
    } else if (other) {
      keys.push(String(n + 1), other, "\r");
    } else {
      if (c.selected.length !== 1) throw new Error(helperLibText.singleSelection);
      keys.push(String(c.selected[0]! + 1));
    }
  });
  // Tek soru, tek seçim: seçim kendisi gönderir. Diğerlerinde gözden geçirme ekranı gelir.
  const sendsItself = questions.length === 1 && !questions[0]!.multi;
  if (!sendsItself) keys.push("1");
  return keys;
}

/** Ekrandaki soru kartına verilen cevap: o anki soru için seçenek numaraları ya da serbest metin. */
export type ScreenAnswer =
  { action: "sec"; choice: number[]; other?: string } | { action: "gonder" } | { action: "atla" };

/**
 * Ekrandaki soru kartının o anki adımı için tuşlar (çok sorulu kartta sıradaki soru ekrana gelince
 * sayfa onu gösterir). Çoklu seçimde istenen küme ile ekranda işaretli olanın farkı basılır, Tab
 * sonraki sekmeye geçer.
 */
export function screenSurveyKeys(card: TeamScreenSurvey, c: ScreenAnswer): string[] {
  if (c.action === "atla") return ["\x1b"];
  if (c.action === "gonder") {
    if (card.question) throw new Error(helperLibText.beforeQuestion);
    return ["1"];
  }
  const s = card.question;
  if (!s) throw new Error(helperLibText.review);
  const valid = new Set(s.options.map((x) => x.no));
  if (c.choice.some((n) => !valid.has(n))) throw new Error(helperLibText.invalidOption);
  const other = c.other ? singleLine(c.other) : "";
  if (s.multi) {
    if (other) throw new Error(helperLibText.multiFree);
    if (!c.choice.length) throw new Error(helperLibText.atLeastOne);
    const requested = new Set(c.choice);
    const keys = s.options
      .filter((x) => requested.has(x.no) !== Boolean(x.marked))
      .map((x) => String(x.no));
    return [...keys, "\t"];
  }
  if (other) {
    if (s.otherNo === null) throw new Error("This question has no free text option");
    return [String(s.otherNo), other, "\r"];
  }
  if (c.choice.length !== 1) throw new Error(helperLibText.singleSelection);
  return [String(c.choice[0])];
}

/** Soru kartı cevabının metin hâli (ekip kaydı ve doğrulama için): "Soru → cevap". */
export function surveySummary(questions: TeamSurveyQuestion[], answers: SurveyAnswer[]): string {
  return questions
    .map((s, i) => {
      const c = answers[i];
      const selected = (c?.selected ?? []).map((x) => s.options[x]?.label ?? "?");
      return `${s.question} → ${[...selected, ...(c?.other ? [c.other] : [])].join(", ")}`;
    })
    .join(" · ");
}

const ws = (path: string, webPort: number) =>
  new WebSocket(`ws://127.0.0.1:${webPort + 1}${path}`, { origin: `http://127.0.0.1:${webPort}` });

/** Tuşlar arası bekleme (TUI her tuşu işleyip yeniden çizsin). */
export const KEY_INTERVAL_MS = 220;

/**
 * Çalışan terminaline tuşları sırayla yazar. Bağlantı açılıp ekran görüntüsü gelince başlar; boyut
 * bildirilmez (terminalin boyutu değişmez).
 */
export function writeTerminal(role: string, keys: readonly Key[], webPort: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = ws(`/terminal/${encodeURIComponent(role)}`, webPort);
    let started = false;
    const time = setTimeout(() => {
      s.terminate();
      reject(new Error(helperLibText.terminalUnreachable));
    }, 8000);
    s.on("message", () => {
      if (started) return;
      started = true;
      void (async () => {
        try {
          for (const d of keys) {
            if (typeof d !== "string") {
              await new Promise((r) => setTimeout(r, d.waitingMs));
              continue;
            }
            s.send(JSON.stringify({ t: "i", d }));
            await new Promise((r) => setTimeout(r, KEY_INTERVAL_MS));
          }
          clearTimeout(time);
          setTimeout(() => s.close(), 200);
          resolve();
        } catch (e) {
          clearTimeout(time);
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      })();
    });
    s.on("error", (e) => {
      clearTimeout(time);
      reject(e);
    });
    s.on("close", (code) => {
      if (!started) {
        clearTimeout(time);
        reject(
          new Error(
            code === 4404 ? helperLibText.noTerminal : helperLibText.terminalUnreachable,
          ),
        );
      }
    });
  });
}

/** Koordinatör sohbetine tek ileti (geçmiş gelince gönderir, kapanır). proje null = genel oturum. */
export function forwardToChat(project: string | null, message: ChatClientMessage, webPort: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = ws(project ? `/sohbet?proje=${encodeURIComponent(project)}` : "/sohbet", webPort);
    let gone = false;
    const time = setTimeout(() => {
      s.terminate();
      reject(new Error(helperLibText.coordinatorUnreachable));
    }, 8000);
    s.on("message", () => {
      if (gone) return;
      gone = true;
      s.send(JSON.stringify(message), (err) => {
        clearTimeout(time);
        setTimeout(() => s.close(), 200);
        if (err) reject(err);
        else resolve();
      });
    });
    s.on("error", (e) => {
      clearTimeout(time);
      reject(e);
    });
  });
}
