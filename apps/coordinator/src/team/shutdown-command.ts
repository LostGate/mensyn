// `ekip kapanis`: bilgisayarı kapatmadan önce çalışan üyelere işlerini güvenli bir noktada bıraktırır
// (WIP commit, .memory\status.md devir notu, ağır komutu durdurma), boşa düşmelerini bekler, notun ve
// commit'in yazıldığını kodla denetler (eksikse bir kez hatırlatır), hazır olanları/olmayanları yazar
// ve düzgün kapanış işaretini bırakır. Açılışta kapanis.ts işarettekilere devir notundan sürdürme
// mesajı gönderir. Vazgeçilirse mesaj alan üyeler işine döner, işaret yazılmaz.
// İzin ya da soru kartı bekleyen üyeye yazılmaz (girdi karta düşer): hazır değil sayılır, açılışta
// plansız kapanış mesajını alır.
import { rmSync } from "node:fs";
import type { StatusView } from "./awareness-run";
import { writeAtomic, type MarkMember, type ClosingMarker } from "../shutdown";
import { SHUTDOWN_MARKER_KEYS } from "@workspace/shared";

export const SHUTDOWN_MESSAGE =
  "[shutdown] The computer is shutting down. Put down what you are doing at a safe point now: commit the " +
  'changes in your worktree as a WIP commit (git add -A; git commit -m "WIP: <topic>"), in the same worktree write a ' +
  "2-4 line handoff note to the repo's .memory\\status.md (what is done, what is next, any half-finished command) and " +
  "commit it, stop any running heavy command (nazik durdur <pid>), then reply only 'ready' and stop. Do not start " +
  "new work; a continue message will reach you on startup.";

/** Devir notu ya da commit eksikken boşa düşen üyeye bir kez giden hatırlatma. */
export const SHUTDOWN_REMINDER =
  "[shutdown] Something is missing for shutdown: your worktree has uncommitted changes or there is no " +
  ".memory\\status.md handoff note. Write the handoff note (what is done, what is next), commit everything, then reply " +
  "only 'ready' and stop.";

/** Vazgeçilince kapanış mesajı almış üyelere giden devam mesajı. */
export const SHUTDOWN_GIVE_UP_MESSAGE =
  "[shutdown] Cancelled, the computer is not shutting down. Continue your work from the handoff note and " +
  "your WIP commit.";

/** Varsayılan bekleme üst sınırı (hatırlatma turu dahil). */
export const SHUTDOWN_WAIT_MS = 10 * 60_000;
export const POLL_MS = 3_000;
/** Mesajdan sonra bu süre geçmeden boşta görünmesi hazır sayılmaz (mesaj henüz işlenmemiş olabilir). */
export const FIRST_REACTION_MS = 8_000;

type Member = StatusView["uyeler"][number];
const busy = (u: Member) => u.durum === "calisiyor" || u.durum === "onay" || u.durum === "cevap";
/** Turu bitmiş ama ağır/arka plan işi süren üye: kapanışta işi kapanır, devir notu istenir. */
const jobRunning = (u: Member) => u.durum === "waiting" && !!u.waiting && u.waiting.kind !== "task";

/** Üyenin hazırlık durumu (arayüzde üye üye işaretlenir). */
export type ShutdownMemberStatus =
  | "bekleniyor" // mesaj gitti, işini bırakıyor
  | "hazir" // boşa düştü; devir notu ve commit tamam
  | "eksik" // hatırlatmaya rağmen not ya da commit eksik
  | "takildi" // izin/soru kartı bekliyor ya da süre doldu
  | "gonderilemedi";

export interface ShutdownResult {
  id: string;
  label: string;
  hazir: boolean;
  devirNotu: boolean | null;
  neden?: string;
  durum?: ShutdownMemberStatus;
  /** Commit'lenmemiş değişiklik kaldı mı (denetlenebildiyse). */
  kirli?: boolean;
}

export interface ShutdownOutput {
  sonuclar: ShutdownResult[];
  bekleme: number;
  /** Vazgeçildiyse null (işaret yazılmaz). */
  isaret: ClosingMarker | null;
  vazgecildi?: boolean;
}

export type ShutdownStage = "suruyor" | "bitti" | "vazgecildi" | "hata";

/** Süren hazırlığın anlık hâli (ekip klasöründe; arayüz okur). */
export const SHUTDOWN_PROGRESS_FILE = "kapanis-hazirligi.json";
/** Bu dosya varsa hazırlıktan vazgeçilmiştir (arayüzün Vazgeç düğmesi yazar). */
export const SHUTDOWN_CANCEL_FILE = "kapanis-iptal.json";
/** Hazırlık bitince giden bildirimin ilk sözcükleri (push.ts sessiz saatte de gönderir). */
export const SHUTDOWN_NOTIFICATION = "Shutdown preparation";

export interface ShutdownProgress {
  surum: 1;
  pid: number;
  basladi: number;
  guncellendi: number;
  asama: ShutdownStage;
  hata?: string;
  bekleMs: number;
  uyeler: ShutdownResult[];
}

export interface ShutdownDependency {
  /** Ekip durum görünümü (farkındalık dosyası); yoksa null. */
  durum: () => StatusView | null;
  /** Bağlı olunan terminal sunucusunun kimliği (`pid@baslangic`); yoksa null. */
  sunucu: () => string | null;
  gonder: (id: string, text: string) => Promise<boolean>;
  devirNotu: (id: string, since: number) => boolean | null;
  /**
   * Üyenin worktree'si var mı; yoksa devir notu ve commit aranmaz (git'siz iş, ör. araştırma).
   * Verilmezse var sayılır.
   */
  workExists?: (id: string) => boolean;
  /** Commit'lenmemiş değişiklik var mı; bilinmiyorsa null. Verilmezse denetlenmez. */
  kirli?: (id: string) => boolean | null;
  markPath: string;
  bekleMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Her yoklamada güncel hâl (arayüzün okuduğu ilerleme dosyası). */
  ilerleme?: (results: ShutdownResult[], stage: ShutdownStage) => void;
  /** Vazgeçildi mi (her yoklamada bakılır). */
  iptal?: () => boolean;
}

export class ShutdownError extends Error {}

export async function shutDown(d: ShutdownDependency): Promise<ShutdownOutput> {
  const now = d.now ?? Date.now;
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const waitMs = d.bekleMs ?? SHUTDOWN_WAIT_MS;
  const first = d.durum();
  if (!first?.bagli)
    throw new ShutdownError("No team state, or not connected to the terminal server.");
  if (now() - Date.parse(first.guncellendi) > 60_000)
    throw new ShutdownError("Team state is stale (is the coordinator running?).");
  const server = d.sunucu();
  const head = now();
  const result = new Map<string, ShutdownResult>();
  const bekleyen = new Map<string, number>(); // id → son mesaj anı
  const reminded = new Set<string>();
  const messageField: string[] = [];
  const list = () => [...result.values()];
  for (const u of first.uyeler) {
    if (u.id === "koordinator" || !(busy(u) || jobRunning(u))) continue;
    const s: ShutdownResult = {
      id: u.id,
      label: u.label,
      hazir: false,
      devirNotu: null,
      durum: "bekleniyor",
    };
    result.set(u.id, s);
    if (u.durum === "onay" || u.durum === "cevap") {
      s.neden =
        u.durum === "onay" ? "waiting for a permission prompt" : "waiting for a question card";
      s.durum = "takildi";
      continue;
    }
    if (await d.gonder(u.id, SHUTDOWN_MESSAGE)) {
      bekleyen.set(u.id, now());
      messageField.push(u.id);
    } else {
      s.neden = "message could not be sent";
      s.durum = "gonderilemedi";
    }
  }
  d.ilerleme?.(list(), "suruyor");
  // Üye iki ardışık yoklamada boşta görünürse işini bırakmıştır; sonra devir notu ve commit kodla
  // denetlenir: eksikse bir kez hatırlatılır, yine eksik bırakırsa "eksik" (hazır değil).
  const idleSeen = new Set<string>();
  let givenUp = false;
  while (bekleyen.size && now() - head < waitMs) {
    await sleep(POLL_MS);
    if (d.iptal?.()) {
      givenUp = true;
      break;
    }
    const g = d.durum();
    for (const [id, sent] of [...bekleyen]) {
      const u = g?.uyeler.find((x) => x.id === id);
      const active = Date.parse(u?.sonEtkinlik ?? "") || 0;
      const idle =
        u !== undefined && !busy(u) && now() - sent >= FIRST_REACTION_MS && active >= sent;
      if (!idle) {
        idleSeen.delete(id);
        continue;
      }
      if (!idleSeen.has(id)) {
        idleSeen.add(id);
        continue;
      }
      idleSeen.delete(id);
      const s = result.get(id)!;
      const audit = d.workExists?.(id) ?? true;
      const not = audit ? d.devirNotu(id, head) : null;
      const dirty = audit ? (d.kirli?.(id) ?? null) : null;
      s.devirNotu = not;
      if (dirty !== null) s.kirli = dirty;
      if (!audit || (not !== false && dirty !== true)) {
        s.hazir = true;
        s.durum = "hazir";
        delete s.neden;
        bekleyen.delete(id);
      } else if (!reminded.has(id) && (await d.gonder(id, SHUTDOWN_REMINDER))) {
        reminded.add(id);
        bekleyen.set(id, now());
        s.neden = not === false ? "waiting for the note" : "waiting for it to be saved";
      } else {
        s.durum = "eksik";
        s.neden = not === false ? "did not note where it left off" : "left unsaved files";
        bekleyen.delete(id);
      }
    }
    d.ilerleme?.(list(), "suruyor");
  }
  if (givenUp) {
    // Kapanış mesajı alan herkes işine döner; işaret yazılmaz (eskisi varsa silinir).
    for (const id of messageField) await d.gonder(id, SHUTDOWN_GIVE_UP_MESSAGE);
    rmSync(d.markPath, { force: true });
    d.ilerleme?.(list(), "vazgecildi");
    return { sonuclar: list(), bekleme: now() - head, isaret: null, vazgecildi: true };
  }
  for (const id of bekleyen.keys()) {
    const s = result.get(id)!;
    s.neden = "time ran out, still working";
    s.durum = "takildi";
  }
  for (const s of result.values())
    if (s.durum === "takildi" || s.durum === "gonderilemedi") s.devirNotu = d.devirNotu(s.id, head);
  const memberEntries: MarkMember[] = list().map((s) => ({
    id: s.id,
    hazir: s.hazir,
    devirNotu: s.devirNotu,
  }));
  const mark: ClosingMarker = { zaman: now(), sunucu: server, uyeler: memberEntries };
  writeAtomic(d.markPath, mark, SHUTDOWN_MARKER_KEYS);
  d.ilerleme?.(list(), "bitti");
  return { sonuclar: list(), bekleme: now() - head, isaret: mark };
}

/** Telefon/sohbet bildirimi: ilk satır başlık, ikinci satır gövde. */
export function shutdownNotificationText(c: ShutdownOutput): string {
  const ready = c.sonuclar.filter((s) => s.hazir).length;
  const n = c.sonuclar.length;
  if (ready === n)
    return `${SHUTDOWN_NOTIFICATION}: you can shut down
${n ? `${n}/${n} members saved their work.` : "No members were working."} Work resumes on its own on startup.`;
  return `${SHUTDOWN_NOTIFICATION} finished: ${ready}/${n} members ready
Those not ready pick up where they left off on startup; you can shut down if you wish.`;
}

export function shutdownText(c: ShutdownOutput): string {
  if (c.vazgecildi) return "Shutdown cancelled; members went back to work.";
  if (!c.sonuclar.length)
    return "No working members. Shutdown marker written; you can shut the computer down.";
  const line = (s: ShutdownResult) =>
    `- ${s.label} (@${s.id}): ${s.hazir ? "ready" : `NOT READY (${s.neden ?? "?"})`}` +
    (s.devirNotu === true
      ? " · handoff note present"
      : s.devirNotu === false
        ? " · no handoff note"
        : "");
  const ready = c.sonuclar.filter((s) => s.hazir).length;
  return [
    `Shutdown: ${ready}/${c.sonuclar.length} members ready (${Math.round(c.bekleme / 1000)} s).`,
    ...c.sonuclar.map(line),
    "Shutdown marker written; you can shut the computer down. Work resumes on its own on startup.",
  ].join("\n");
}
