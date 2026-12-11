// Güncelleme sonrası devam (2026-10-20): canlı güncelleme koordinatörü yeniden başlatırken işi süren
// çalışanlar (meşgul ya da elinde açık iş olan) dosyaya kaydedilir; yeni koordinatör açılınca bu üyeler
// boşa düştüğünde "[devam]" mesajı alır. Boştaki (işi olmayan) üye kaydedilmez, uyandırılmaz.
// Kayıt eski süreçte yazılır; aynı süreç (henüz kapanmadan) mesaj göndermez.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { storedRead, storedWrite, CONTINUE_RECORD_KEYS } from "@workspace/shared";
import type { Logger } from "./logger";

export const CONTINUE_FILE = "guncelleme-devam.json";
/** Bu süreden eski kayıt yok sayılır (güncelleme takıldıysa sonsuza kadar beklemesin). */
export const CONTINUE_LIFETIME_MS = 30 * 60_000;
/** Üye bu kadar süredir sessizse boşta sayılır (yeni oturum açılırken yazılan girdi kaybolmasın). */
export const CONTINUE_IDLE_MS = 15_000;

const COORDINATOR_ID = "koordinator";

export interface ContinueMember {
  id: string;
  proje: string | null;
  /** Kayıt anında elinde açık iş vardı: mesaj, iş hâlâ açıksa gider (dönüş yaptıysa gitmez). */
  isli: boolean;
  /** Hazır metin (kapanış devamı); yoksa güncelleme metni. */
  mesaj?: string;
  /** İşi veren koordinatörün oturum adı (kapanış devamında bilgi satırı için). */
  koordinator?: string | null;
  /** Elindeki iş numarası (bilgi satırı için). */
  isNo?: number | null;
}

export interface ContinueRecord {
  pid: number;
  zaman: number;
  hedef: string;
  uyeler: ContinueMember[];
  /** Kaydı yazan süreç de gönderir (terminal sunucusu koordinatör açıkken yeniden başladı). */
  ayniSurec?: boolean;
}

export interface Member {
  id: string;
  busy: boolean;
  open: boolean;
  lastOutputAt: number;
  action?: { kind: string; time: string } | undefined;
}

type TaskList = (id: string) => { project?: string | null }[] | null;

/** Saf: güncelleme anında işi süren çalışanlar (koordinatör hariç). */
export function continueMembers(members: Member[], tasks: TaskList): ContinueMember[] {
  const out: ContinueMember[] = [];
  for (const u of members) {
    if (u.id === COORDINATOR_ID) continue;
    const isOpen = tasks(u.id) ?? [];
    if (!u.busy && !isOpen.length) continue;
    out.push({ id: u.id, proje: isOpen[0]?.project ?? null, isli: isOpen.length > 0 });
  }
  return out;
}

export function continueMessage(project: string | null): string {
  return (
    `${project ? `[${project}] ` : ""}[devam] The update is finished. If you have unfinished work, continue from the handover note ` +
    `(.memory\\status.md in your worktree) or from where you left off, and report back to the coordinator when done. ` +
    `If the work was already finished and you reported the result, do nothing.`
  );
}

export interface UpdateContinueDependency {
  dosya: string;
  ekip: { snapshot(): Member[]; submit(id: string, text: string): boolean };
  tasks: TaskList;
  /** Üye bu andan sonra koordinatöre yazdı mı (dönüş yaptıysa devam gerekmez). */
  returned?: (id: string, since: number) => boolean;
  log: Logger;
  now?: () => number;
  pid?: number;
  /** Mesaj üyeye gittikten sonra (kapanış devamı: koordinatöre bilgi satırı). */
  sent?: (u: ContinueMember) => void;
  /** Üye meşgul mü (varsayılan `busy`); kapanış devamı kapanmadan kalma bayat turu saymaz. */
  isBusy?: (u: Member, record: ContinueRecord) => boolean;
  /** Ömür bu andan sayılır (kapı geç açıldıysa kayıt beklerken eskimesin; calisma-kapisi.ts). */
  lifespanStart?: () => number | null;
  /** Bir tikte en fazla bu kadar üyeye mesaj (açılışta hepsi aynı anda yığılmasın). */
  perTick?: number;
}

export class UpdateContinue {
  constructor(private readonly d: UpdateContinueDependency) {}

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  private get pid(): number {
    return this.d.pid ?? process.pid;
  }

  /** Güncelleme başlamadan önce (eski süreçte): işi süren üyeleri yazar. */
  kaydet(target: string): ContinueMember[] {
    const members = continueMembers(this.d.ekip.snapshot(), this.d.tasks);
    if (!members.length) {
      rmSync(this.d.dosya, { force: true });
      return members;
    }
    const record: ContinueRecord = {
      pid: this.pid,
      zaman: this.now,
      hedef: target,
      uyeler: members,
    };
    // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
    writeFileSync(this.d.dosya, JSON.stringify(storedWrite(record, CONTINUE_RECORD_KEYS), null, 2));
    this.d.log.info(
      { uyeler: members.map((u) => u.id), hedef: target },
      "update: members that will continue",
    );
    return members;
  }

  private oku(): ContinueRecord | null {
    if (!existsSync(this.d.dosya)) return null;
    try {
      return storedRead<ContinueRecord>(
        JSON.parse(readFileSync(this.d.dosya, "utf8")),
        CONTINUE_RECORD_KEYS,
      );
    } catch {
      rmSync(this.d.dosya, { force: true });
      return null;
    }
  }

  /** Yeni süreçte periyodik: boşa düşen kayıtlı üyeye devam mesajı. Gönderilen kimlikleri döner. */
  tick(): string[] {
    const record = this.oku();
    if (!record || (record.pid === this.pid && !record.ayniSurec)) return [];
    const now = this.now;
    if (now - Math.max(record.zaman, this.d.lifespanStart?.() ?? 0) > CONTINUE_LIFETIME_MS) {
      this.d.log.info({ uyeler: record.uyeler.map((u) => u.id) }, "update continuation timed out");
      rmSync(this.d.dosya, { force: true });
      return [];
    }
    const snap = this.d.ekip.snapshot();
    const sent: string[] = [];
    const remaining: ContinueMember[] = [];
    for (const u of record.uyeler) {
      if (this.d.perTick !== undefined && sent.length >= this.d.perTick) {
        remaining.push(u);
        continue;
      }
      const s = snap.find((x) => x.id === u.id);
      const busy = s ? (this.d.isBusy ? this.d.isBusy(s, record) : s.busy) : true;
      if (!s?.open || busy || now - s.lastOutputAt < CONTINUE_IDLE_MS) {
        remaining.push(u);
        continue;
      }
      // İşi açıktı ve o arada sonucu döndü (iş kapandı): devam gerekmez.
      const isOpen = this.d.tasks(u.id);
      if (u.isli && isOpen !== null && !isOpen.length) continue;
      if (!u.isli && this.d.returned?.(u.id, record.zaman)) continue;
      if (this.d.ekip.submit(u.id, u.mesaj ?? continueMessage(u.proje))) {
        sent.push(u.id);
        this.d.sent?.(u);
      } else remaining.push(u);
    }
    if (sent.length)
      this.d.log.info({ uyeler: sent, hedef: record.hedef }, "continue message sent");
    if (remaining.length)
      writeFileSync(
        this.d.dosya,
        JSON.stringify(
          storedWrite({ ...record, uyeler: remaining }, CONTINUE_RECORD_KEYS),
          null,
          2,
        ),
      );
    else rmSync(this.d.dosya, { force: true });
    return sent;
  }
}
