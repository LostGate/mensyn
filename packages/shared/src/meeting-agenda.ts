// `meetings.agenda` sütununun JSON biçimi: `[{ report, data: Agenda }]`. Eski kayıtlar Türkçe alan adlarıyla
// (`rapor`, `veri`, `bitenler` …) yazılmıştı; okunurken yeni adlara çevrilir (alan 12).
import type { KeyTable } from "./legacy-keys";

export interface Agenda {
  period: { start: string; end: string };
  finished: { title: string; project: string; status: string }[];
  running: { title: string; project: string; status: string; progress: string | null }[];
  blocked: { title: string; project: string; reason: string | null }[];
  pendingApprovals: { title: string; kind: string; waitingHours: number }[];
  questions: { id: string; question: string; task: string; urgent: boolean }[];
  usage: { session: number | null; week: number | null } | null;
  backup: { at: string; errors: number } | null;
  renewals: { name: string; date: string; amount: string }[];
}

export interface MeetingAgendaEntry {
  report: string;
  data?: Agenda;
}

/** `approvals.previews`: "dosyalar" önizlemesindeki dosya nesneleri (`files[]`); diğer önizlemelerde `files` dize listesidir. */
export const APPROVAL_PREVIEW_LEGACY_KEYS: KeyTable = {
  files: { keys: { ad: "name", boyut: "size" } },
};

const TITLE_ITEM: KeyTable = {
  baslik: "title",
  proje: "project",
  durum: "status",
  ilerleme: "progress",
  neden: "reason",
};

export const AGENDA_LEGACY_KEYS: KeyTable = {
  donem: { to: "period", keys: { baslangic: "start", bitis: "end" } },
  bitenler: { to: "finished", keys: TITLE_ITEM },
  surenler: { to: "running", keys: TITLE_ITEM },
  engellenenler: { to: "blocked", keys: TITLE_ITEM },
  onay_bekleyenler: {
    to: "pendingApprovals",
    keys: { baslik: "title", tur: "kind", bekleme_saat: "waitingHours" },
  },
  sorular: { to: "questions", keys: { soru: "question", gorev: "task", acil: "urgent" } },
  kullanim: { to: "usage", keys: { oturum: "session", hafta: "week" } },
  yedek: { to: "backup", keys: { hata: "errors" } },
  yenilemeler: { to: "renewals", keys: { ad: "name", tarih: "date", tutar: "amount" } },
};

export const MEETING_AGENDA_LEGACY_KEYS: KeyTable = {
  rapor: "report",
  veri: { to: "data", keys: AGENDA_LEGACY_KEYS },
};
