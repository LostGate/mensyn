// Terminal ekibi (Direktör kararı, 2026-09-27): her rol arayüzde canlı bir Claude Code terminali.
// Çalışanlar birbirine iş paslamaz; yalnız koordinatörle konuşur (SendMessage, @ad).
import {
  activeSetup,
  defaultRoleName,
  teamName,
  workerModelKey,
  WORKER_COUNT_MAX,
  type TeamSetup,
} from "./kurulum";
import { MODEL_IDS, WORKER_MODEL_IDS, modelLabel } from "./models";

export interface TeamRole {
  /** Oturum adı (`claude --name`); diğer terminaller bu adla mesaj atar. */
  id: string;
  label: string;
  model: string;
  /** packages/prompts/team/<prompt>.md (eski ad: calisan → worker; çözümleyici bakar) */
  prompt: string;
  /** Otomatik mod her modelde yok (Haiku 4.5): o zaman düzenlemeler + bu araçlar sorulmadan çalışır. */
  noAutoMode?: { allowedTools: string[] };
  /** PTY terminali yerine Agent SDK oturumu (arayüzde sohbet olarak görünür; ızgarada yer almaz). */
  sohbet?: true;
}

// Genel çalışanlar (Direktör, 2026-10-16): uzman roller yerine eş çalışanlar. Sayı ve her çalışanın
// modeli Ayarlar'dan değişir (2026-12-05; kurulum `ekip.calisanSayisi`, `ekip.modeller`): sabit liste
// yok, her soran o anki kurulumu okur. Web tarafı kurulumu açıkça verir (gömülü değer derlemede kalır).

const activeTeam = (): TeamSetup => activeSetup().ekip;

/** Çalışan sayısı (etkin kurulum; `team` verilirse o). */
export function workerCount(team: Pick<TeamSetup, "calisanSayisi"> = activeTeam()): number {
  return team.calisanSayisi;
}

/** Çalışan oturum adları: `calisan1..n`. */
export function workerIds(team: Pick<TeamSetup, "calisanSayisi"> = activeTeam()): string[] {
  return Array.from({ length: workerCount(team) }, (_, i) => `calisan${i + 1}`);
}

/** Geçerli bir çalışan kimliği mi (`calisan1..12`; şu an ekipte olmasa da). */
export function isWorkerId(id: string): boolean {
  const n = /^calisan([1-9]\d?)$/.exec(id)?.[1];
  return n !== undefined && Number(n) <= WORKER_COUNT_MAX;
}

/**
 * Çalışanların görünen adları (kartlar, 3B ofis, ekip durumu, bildirimler): kurulum ayarından
 * (`ekip.adlar`), yoksa "Çalışan n". Oturum adları (calisanN) ve mesaj yönlendirmesi değişmez.
 */
export function workerNames(): string[] {
  return workerIds().map((id) => teamName(id));
}

/** Çalışanın modeli (kimlik): ayardaki seçim, yoksa zor iş çalışanı Fable, diğerleri Opus. */
export function workerModel(id: string, team: TeamSetup = activeTeam()): string {
  return WORKER_MODEL_IDS[workerModelKey(team, id)];
}

/**
 * Fable'da çalışan çalışanlar; ekipte model ayrımı yoksa (hepsi Fable ya da hiçbiri) boş. Koordinatör
 * zor işi bunlara verir, kısa işi vermez.
 */
export function hardTaskWorkers(team: TeamSetup = activeTeam()): string[] {
  const ids = workerIds(team);
  const fable = ids.filter((id) => workerModelKey(team, id) === "fable");
  return fable.length === ids.length ? [] : fable;
}

/** İlk Fable çalışanı (eski tek çalışanlı arayüz); yoksa null. */
export function hardTaskWorker(): string | null {
  return hardTaskWorkers()[0] ?? null;
}

/** Ekibin model özeti, modele göre gruplu: "Pixel, Byte: Opus 5.5 · Mochi: Fable 5.2". */
export function teamModelSummary(team: TeamSetup = activeTeam()): string {
  const groups = new Map<string, string[]>();
  for (const id of workerIds(team)) {
    const label = modelLabel(workerModel(id, team));
    groups.set(label, [...(groups.get(label) ?? []), team.adlar[id] ?? defaultRoleName(id)]);
  }
  return [...groups].map(([label, names]) => `${names.join(", ")}: ${label}`).join(" · ");
}

/**
 * Genel koordinatörün modeli (2026-12-01: Fable 5.2 denemesi bitti, Opus 5.5). Proje
 * koordinatörleri koordinatör rolünün modelinde kalır.
 */
export const GENERAL_COORDINATOR_MODEL: string = MODEL_IDS.opus;

// Ad ve model alanları erişildiği anda kurulumdan okunur: ayar değişince (yeniden başlatmadan)
// node süreçleri yeni adı görür. Nesne yayılınca (`{ ...r }`) o anki değer kopyalanır.
const workerRoles = new Map<string, TeamRole>();
/** Çalışan rolü (kimlik başına tek nesne; ad ve model canlı okunur). */
export function workerRole(id: string): TeamRole {
  let role = workerRoles.get(id);
  if (!role) {
    role = {
      id,
      // Model adın içinde yazılmaz: arayüz gerçek oturum modelini ayrı etiketle gösterir (2026-11-24).
      get label() {
        return teamName(id);
      },
      get model() {
        return workerModel(id);
      },
      prompt: "calisan",
    };
    workerRoles.set(id, role);
  }
  return role;
}

export const COORDINATOR_ROLE: TeamRole = {
  id: "koordinator",
  // Arayüz dilinde: "Coordinator" / "Koordinatör" (erişildiği anda okunur).
  get label() {
    return defaultRoleName("koordinator");
  },
  model: MODEL_IDS.opus,
  prompt: "koordinator",
  sohbet: true,
};

/**
 * Ekip rolleri: koordinatör + o anki çalışanlar. `team` verilirse o kurulumla (web: taze kurulum);
 * o zaman ad ve model de o kurulumdan kopyalanır.
 */
export function teamRoleList(team?: TeamSetup): TeamRole[] {
  if (!team) return [COORDINATOR_ROLE, ...workerIds().map(workerRole)];
  return [
    COORDINATOR_ROLE,
    ...workerIds(team).map((id) => ({
      id,
      label: team.adlar[id] ?? defaultRoleName(id),
      model: workerModel(id, team),
      prompt: "calisan",
    })),
  ];
}

/** Terminal ızgarasında PTY olarak açılan roller (sohbet oturumu olanlar hariç). */
export function terminalRoleList(team?: TeamSetup): TeamRole[] {
  return teamRoleList(team).filter((r) => !r.sohbet);
}

/**
 * Eski uzman rol adları → yeni çalışan (geçiş takma adı). Eski onay kartlarının Düzelt notu,
 * "@mekanik" diye yazılan mesaj ve eski worktree klasörleri bu eşlemeyle yeni çalışana gider.
 */
export const OLD_ROLES: Readonly<Record<string, string>> = {
  yazilim: "calisan1",
  yazilim2: "calisan2",
  yazilim3: "calisan3",
  mekanik: "calisan4",
  elektronik: "calisan5",
  arge: "calisan6",
};

/** Rol kimliği: eski uzman adı yeni çalışana çevrilir, diğerleri olduğu gibi. */
export function roleIdentity(id: string): string {
  return OLD_ROLES[id] ?? id;
}

/**
 * Rolün arayüzde görünen adı; bilinmeyen kimlik olduğu gibi döner. Ekipten çıkmış çalışan
 * (`calisan9`, sayı sonradan azaldı) eski kayıtlarda adıyla görünmeye devam eder.
 */
export function roleLabel(id: string): string {
  const identity = roleIdentity(id);
  if (identity === COORDINATOR_ROLE.id) return COORDINATOR_ROLE.label;
  return isWorkerId(identity) ? teamName(identity) : id;
}

/** Terminal akışının portu: web arayüzünün bir üstü. */
export function terminalPort(webPort: number): number {
  return webPort + 1;
}
