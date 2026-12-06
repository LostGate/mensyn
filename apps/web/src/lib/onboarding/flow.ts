// Karşılama akışının saf durumu: adım sırası, cevaplar, geçişler ve cevap özeti.
// Bileşenler (components/onboarding) yalnız bu durumu çizer; test edilebilir mantık burada.
import { onboardingTr } from "@/lib/strings-onboarding";
import { onboardingEn } from "@/lib/strings-onboarding-en";
import { programInfo, type ProgramId } from "./programs";

export type OnboardingLang = "en" | "tr";

export const STEPS = [
  "welcome",
  "tour",
  "name",
  "goals",
  "prefs",
  "about",
  "tools",
  "team",
  "chat",
  "summary",
  "first-task",
  "done",
] as const;
export type StepId = (typeof STEPS)[number];

/** Sol raydaki bölümler: her adım bir bölüme düşer (karşılama ve kutlama raysızdır). */
export const SECTIONS = [
  { id: "you", steps: ["name", "goals", "prefs", "about"] },
  { id: "setup", steps: ["tools", "team"] },
  { id: "profile", steps: ["chat", "summary"] },
  { id: "start", steps: ["first-task"] },
] as const satisfies readonly { id: string; steps: readonly StepId[] }[];
export type SectionId = (typeof SECTIONS)[number]["id"];

export const TOUR_SCENES = ["team", "ask", "approve"] as const;
export type TourScene = (typeof TOUR_SCENES)[number];

export const ROLES = [
  "calisan1",
  "calisan2",
  "calisan3",
  "calisan4",
  "calisan5",
  "calisan6",
] as const;
export type Role = (typeof ROLES)[number];
export type TeamNames = Record<Role, string>;

export const GOAL_IDS = [
  "software",
  "hardware",
  "research",
  "design",
  "video",
  "writing",
  "learning",
  "business",
] as const;
export type GoalId = (typeof GOAL_IDS)[number];

/** Zevk soruları; `multi` olanlarda birden çok seçenek seçilebilir. */
export const PREF_QUESTIONS = {
  tone: { multi: false, options: ["short", "detailed", "casual"] },
  autonomy: { multi: false, options: ["just-do", "ask-first"] },
  priority: { multi: true, options: ["quality", "speed", "cost", "learning"] },
  style: { multi: true, options: ["minimal", "bold", "playful", "technical"] },
} as const;
export type PrefKey = keyof typeof PREF_QUESTIONS;
export const PREF_KEYS = Object.keys(PREF_QUESTIONS) as PrefKey[];
export type Prefs = { [K in PrefKey]: (typeof PREF_QUESTIONS)[K]["options"][number][] };

export const TEAM_PRESETS: Record<string, readonly string[]> = {
  classic: ["Pixel", "Byte", "Nova", "Luna", "Bolt", "Mochi"],
  stars: ["Vega", "Lyra", "Orion", "Atlas", "Sirius", "Rigel"],
  gems: ["Ruby", "Jade", "Onyx", "Opal", "Amber", "Topaz"],
  snacks: ["Simit", "Lokum", "Pide", "Kumru", "Kumpir", "Baklava"],
};

export const NAME_MAX = 24;
export const NOTE_MAX = 600;
export const ABOUT_MAX = 1500;

/** Temiz kurulumdaki yer tutucu adlar ("Kullanıcı", "Çalışan 3"): akışta boş/öneri sayılır. */
const PLACEHOLDER_OWNER = /^(kullanıcı|user)$/i;
const PLACEHOLDER_ROLE = /^(çalışan|calisan|agent)[ -]?\d+$/i;

/** Program adımında her programın son hâli (profile ve özete yazılır). */
export type ToolChoice = "installed" | "skipped";

export interface Answers {
  lang: OnboardingLang;
  ownerName: string;
  addressAs: string;
  usageGoals: GoalId[];
  /** "Kendi cümlemle anlatayım": amaç sorusunun serbest metni. */
  goalsNote: string;
  prefs: Prefs;
  prefNotes: Record<PrefKey, string>;
  /** Kendini serbestçe anlattığı adım. */
  about: string;
  tools: Partial<Record<ProgramId, ToolChoice>>;
  teamNames: TeamNames;
  /** Seçilen ilk görev (bitince koordinatör kutusuna yazılır); boş = yok. */
  firstTask: string;
}

export interface FlowState {
  step: StepId;
  /** Tercih adımındaki alt soru sırası. */
  prefIndex: number;
  /** Tanıtım adımındaki sahne sırası. */
  tourIndex: number;
  answers: Answers;
  /** Son geçişin yönü (giriş animasyonu için). */
  direction: 1 | -1;
  /** Ad kurulumda verildi: ad adımı yeniden sormaz, doğrulatır. */
  nameFromSetup: boolean;
}

export function presetNames(preset: keyof typeof TEAM_PRESETS): TeamNames {
  const names = TEAM_PRESETS[preset] ?? TEAM_PRESETS.classic!;
  return Object.fromEntries(ROLES.map((r, i) => [r, names[i]!])) as TeamNames;
}

const emptyNotes = (): Record<PrefKey, string> => ({
  tone: "",
  autonomy: "",
  priority: "",
  style: "",
});

export function initialState(init: {
  lang: OnboardingLang;
  ownerName?: string;
  addressAs?: string;
  teamNames?: Partial<Record<string, string>>;
  usageGoals?: string[];
}): FlowState {
  const base = presetNames("classic");
  const teamNames = Object.fromEntries(
    ROLES.map((r) => {
      const n = init.teamNames?.[r]?.trim() ?? "";
      return [r, n && !PLACEHOLDER_ROLE.test(n) ? n : base[r]];
    }),
  ) as TeamNames;
  const owner = init.ownerName?.trim() ?? "";
  const ownerName = PLACEHOLDER_OWNER.test(owner) ? "" : owner;
  return {
    step: "welcome",
    prefIndex: 0,
    tourIndex: 0,
    direction: 1,
    nameFromSetup: ownerName !== "",
    answers: {
      lang: init.lang,
      ownerName,
      addressAs: init.addressAs ?? "",
      usageGoals: (init.usageGoals ?? []).filter((g): g is GoalId =>
        (GOAL_IDS as readonly string[]).includes(g),
      ),
      goalsNote: "",
      prefs: { tone: [], autonomy: [], priority: [], style: [] },
      prefNotes: emptyNotes(),
      about: "",
      tools: {},
      teamNames,
      firstTask: "",
    },
  };
}

export type FlowAction =
  | { type: "next" }
  | { type: "back" }
  | { type: "goto"; step: StepId }
  | { type: "lang"; lang: OnboardingLang }
  | { type: "name"; ownerName: string }
  | { type: "address"; addressAs: string }
  | { type: "toggle-goal"; goal: GoalId }
  | { type: "goals-note"; text: string }
  | { type: "pref"; key: PrefKey; value: string }
  | { type: "pref-note"; key: PrefKey; text: string }
  | { type: "about"; text: string }
  | { type: "tool"; id: ProgramId; choice: ToolChoice | null }
  | { type: "team-name"; role: Role; name: string }
  | { type: "team-preset"; names: TeamNames }
  | { type: "first-task"; text: string };

const filled = (t: string) => t.trim().length > 0;

/** Tercih sorusu cevaplandı mı: seçim ya da kendi cümlesi. */
export function prefAnswered(a: Answers, key: PrefKey): boolean {
  return a.prefs[key].length > 0 || filled(a.prefNotes[key]);
}

/** Adım ileri gidebilir mi (zorunlu cevap var mı)? Serbest metin seçimin yerini tutar. */
export function canAdvance(s: FlowState): boolean {
  const a = s.answers;
  switch (s.step) {
    case "name":
      return filled(a.ownerName) && filled(a.addressAs);
    case "goals":
      return a.usageGoals.length > 0 || filled(a.goalsNote);
    case "prefs":
      return prefAnswered(a, PREF_KEYS[s.prefIndex]!);
    case "team":
      return ROLES.every((r) => filled(a.teamNames[r])) && !hasDuplicateNames(a.teamNames);
    default:
      return true;
  }
}

export function hasDuplicateNames(names: TeamNames): boolean {
  const seen = new Set<string>();
  for (const r of ROLES) {
    const n = names[r].trim().toLocaleLowerCase();
    if (seen.has(n)) return true;
    seen.add(n);
  }
  return false;
}

function moveTo(s: FlowState, step: StepId, direction: 1 | -1): FlowState {
  return {
    ...s,
    step,
    direction,
    prefIndex: step === "prefs" && direction === -1 ? PREF_KEYS.length - 1 : 0,
    tourIndex: step === "tour" && direction === -1 ? TOUR_SCENES.length - 1 : 0,
  };
}

function move(s: FlowState, delta: 1 | -1): FlowState {
  const i = STEPS.indexOf(s.step);
  return moveTo(s, STEPS[Math.min(STEPS.length - 1, Math.max(0, i + delta))]!, delta);
}

function toggle<T>(list: readonly T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function flowReducer(s: FlowState, a: FlowAction): FlowState {
  switch (a.type) {
    case "next":
      if (!canAdvance(s)) return s;
      if (s.step === "tour" && s.tourIndex < TOUR_SCENES.length - 1)
        return { ...s, tourIndex: s.tourIndex + 1, direction: 1 };
      if (s.step === "prefs" && s.prefIndex < PREF_KEYS.length - 1)
        return { ...s, prefIndex: s.prefIndex + 1, direction: 1 };
      return move(s, 1);
    case "back":
      if (s.step === "tour" && s.tourIndex > 0)
        return { ...s, tourIndex: s.tourIndex - 1, direction: -1 };
      if (s.step === "prefs" && s.prefIndex > 0)
        return { ...s, prefIndex: s.prefIndex - 1, direction: -1 };
      // Kutlamadan ve karşılamadan geri dönülmez.
      if (s.step === "welcome" || s.step === "done") return s;
      return move(s, -1);
    case "goto": {
      // Raydan yalnız geçilmiş adımlara dönülür (özetten "düzelt" de buradan).
      const from = STEPS.indexOf(s.step);
      const to = STEPS.indexOf(a.step);
      if (to < 0 || to >= from || a.step === "welcome" || s.step === "done") return s;
      return moveTo(s, a.step, -1);
    }
    case "lang":
      return { ...s, answers: { ...s.answers, lang: a.lang } };
    case "name":
      return { ...s, answers: { ...s.answers, ownerName: a.ownerName.slice(0, 60) } };
    case "address":
      return { ...s, answers: { ...s.answers, addressAs: a.addressAs.slice(0, 60) } };
    case "toggle-goal":
      return { ...s, answers: { ...s.answers, usageGoals: toggle(s.answers.usageGoals, a.goal) } };
    case "goals-note":
      return { ...s, answers: { ...s.answers, goalsNote: a.text.slice(0, NOTE_MAX) } };
    case "pref": {
      const q = PREF_QUESTIONS[a.key];
      if (!(q.options as readonly string[]).includes(a.value)) return s;
      const cur = s.answers.prefs[a.key] as string[];
      const nextList = q.multi ? toggle(cur, a.value) : cur[0] === a.value ? [] : [a.value];
      return { ...s, answers: { ...s.answers, prefs: { ...s.answers.prefs, [a.key]: nextList } } };
    }
    case "pref-note":
      return {
        ...s,
        answers: {
          ...s.answers,
          prefNotes: { ...s.answers.prefNotes, [a.key]: a.text.slice(0, NOTE_MAX) },
        },
      };
    case "about":
      return { ...s, answers: { ...s.answers, about: a.text.slice(0, ABOUT_MAX) } };
    case "tool": {
      const tools = { ...s.answers.tools };
      if (a.choice) tools[a.id] = a.choice;
      else delete tools[a.id];
      return { ...s, answers: { ...s.answers, tools } };
    }
    case "team-name":
      return {
        ...s,
        answers: {
          ...s.answers,
          teamNames: { ...s.answers.teamNames, [a.role]: a.name.slice(0, NAME_MAX) },
        },
      };
    case "team-preset":
      return { ...s, answers: { ...s.answers, teamNames: a.names } };
    case "first-task":
      return { ...s, answers: { ...s.answers, firstTask: a.text.slice(0, NOTE_MAX) } };
  }
}

export function sectionOf(step: StepId): SectionId | null {
  return SECTIONS.find((sec) => (sec.steps as readonly StepId[]).includes(step))?.id ?? null;
}

/** Soru adımları boyunca ilerleme (0–1): ad → ilk görev; tercih alt soruları ara değer verir. */
export function questionProgress(s: FlowState): number {
  if (s.step === "done") return 1;
  const steps = SECTIONS.flatMap((sec) => sec.steps as readonly StepId[]);
  const i = steps.indexOf(s.step);
  if (i < 0) return 0;
  const sub = s.step === "prefs" ? s.prefIndex / PREF_KEYS.length : 0;
  return (i + sub) / steps.length;
}

/** İlk görev önerileri: seçilen amaçlara göre en çok üç, eksik kalırsa genel öneriler. */
export function firstTaskIds(goals: readonly GoalId[]): string[] {
  const byGoal: Record<GoalId, string> = {
    software: "repo-tour",
    hardware: "bom-check",
    research: "research-brief",
    design: "moodboard",
    video: "video-plan",
    writing: "report-draft",
    learning: "study-plan",
    business: "market-scan",
  };
  const ids = [...new Set(goals.map((g) => byGoal[g]))];
  for (const extra of ["weekly-plan", "workspace-tour"]) if (ids.length < 3) ids.push(extra);
  return ids.slice(0, 3);
}

const note = (label: string, text: string) =>
  filled(text) ? [`${label} (in their own words): ${text.trim()}`] : [];

/** Koordinatöre giden, cevapların İngilizce düz metin özeti (model için tek dil yeter). */
export function answersSummary(a: Answers): string {
  const p = a.prefs;
  const list = (v: readonly string[]) => (v.length ? v.join(", ") : "-");
  const autonomy =
    p.autonomy[0] === "just-do"
      ? "just do it, no need to ask"
      : p.autonomy[0] === "ask-first"
        ? "ask first"
        : "-";
  const tools = (Object.entries(a.tools) as [ProgramId, ToolChoice][]).map(
    ([id, c]) => `${programInfo(id).name} ${c === "skipped" ? "(skipped for now)" : "(ready)"}`,
  );
  return [
    `Name: ${a.ownerName.trim()}`,
    `Address them as: ${a.addressAs.trim()}`,
    `Interface language: ${a.lang === "tr" ? "Turkish" : "English"}`,
    `Will use Mensyn for: ${list(a.usageGoals)}`,
    ...note("Goals", a.goalsNote),
    `Communication tone: ${list(p.tone)}`,
    ...note("Communication", a.prefNotes.tone),
    `When something is safe: ${autonomy}`,
    ...note("Autonomy", a.prefNotes.autonomy),
    `Priorities when deciding: ${list(p.priority)}`,
    ...note("Priorities", a.prefNotes.priority),
    `Visual taste: ${list(p.style)}`,
    ...note("Taste", a.prefNotes.style),
    ...(filled(a.about) ? [`About themselves (free text): ${a.about.trim()}`] : []),
    ...(tools.length ? [`Programs: ${tools.join(", ")}`] : []),
    `Team names: ${ROLES.map((r) => a.teamNames[r]).join(", ")}`,
  ].join("\n");
}

function profileStrings(a: Answers) {
  return (a.lang === "tr" ? onboardingTr : onboardingEn).profile;
}

/**
 * Koordinatöre ulaşılamazsa yerelde yazılan profil. Var olan profil korunur, yeni bilgiler
 * tarihli bir bölüm olarak eklenir.
 */
export function fallbackProfile(a: Answers, existing: string, today: string): string {
  const t = profileStrings(a);
  const lines = answersSummary(a)
    .split("\n")
    .map((l) => `- ${l} (${today})`);
  const section = [t.answers, ...lines].join("\n");
  if (existing.trim()) return `${existing.trimEnd()}\n\n${section}\n`;
  return `${t.title(a.ownerName.trim())}\n\n${section}\n`;
}

/** Profil uç noktası `# ` başlığıyla başlayan metin ister; modelin cevabı başlıksızsa eklenir. */
export function ensureProfileHeading(markdown: string, a: Answers): string {
  const text = markdown.trim();
  const first = text.split("\n").find((l) => l.trim()) ?? "";
  if (/^#\s+\S/.test(first)) return `${text}\n`;
  return `${profileStrings(a).title(a.ownerName.trim())}\n\n${text}\n`;
}

// --- Özet adımı: profil metni ⇄ düzenlenebilir bölümler ---------------------------------------

export interface SummarySection {
  heading: string;
  lines: string[];
}

export interface ProfileOutline {
  title: string;
  /** Başlıkla ilk bölüm arasındaki serbest satırlar (aynen korunur). */
  preamble: string[];
  sections: SummarySection[];
}

/** Profil markdown'ını özet ekranının bölüm/madde yapısına ayırır. */
export function outlineProfile(markdown: string): ProfileOutline {
  const out: ProfileOutline = { title: "", preamble: [], sections: [] };
  let cur: SummarySection | null = null;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!out.title && !cur && /^#\s+/.test(line)) {
      out.title = line.replace(/^#\s+/, "");
      continue;
    }
    if (/^##\s+/.test(line)) {
      cur = { heading: line.replace(/^##\s+/, ""), lines: [] };
      out.sections.push(cur);
      continue;
    }
    if (!line.trim()) continue;
    if (cur) cur.lines.push(line.replace(/^\s*[-*]\s+/, ""));
    else out.preamble.push(line);
  }
  return out;
}

/** Düzenlenmiş yapıyı yeniden profil metnine çevirir; boş maddeler ve bölümler atılır. */
export function profileFromOutline(o: ProfileOutline): string {
  const parts = [`# ${o.title.trim()}`];
  if (o.preamble.length) parts.push(o.preamble.join("\n"));
  for (const sec of o.sections) {
    const lines = sec.lines.map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    parts.push([`## ${sec.heading.trim()}`, ...lines.map((l) => `- ${l}`)].join("\n"));
  }
  return `${parts.join("\n\n")}\n`;
}

/** Bu oturumda eklenen (bugünün tarihli) madde: özet ekranında "yeni" diye işaretlenir. */
/** Maddenin tarih öneki ("2026-12-05: ", "(2026-12-05)", "2026-12-05 —") ve geri kalanı; özet ekranı
 *  tarihi gizler, düzenlenen metni aynı önekle geri yazar. */
export function splitDatePrefix(line: string): [prefix: string, body: string] {
  const m = line.match(/^\(?\d{4}-\d{2}-\d{2}\)?\s*[:–—-]?\s*/);
  return m ? [m[0], line.slice(m[0].length)] : ["", line];
}

export function isNewLine(line: string, today: string): boolean {
  return line.includes(today);
}
