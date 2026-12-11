// Kullanıcıyı bekleyen çalışan işleri (2026-11-16): ekip kartında yanıt, üst çubukta adıyla düğme,
// pencere başlığında sayı. Veri Toplantı'nın bekleyen listesiyle aynı (lib/toplanti-veri.ts).
import type { TeamSurveyQuestion, MeetingPending } from "@workspace/db";
import { isWorkerId } from "@workspace/shared";
import type { SurveyAnswer } from "./meeting-survey";
import { teamLibText } from "./strings-lib";

/** Çalışan terminalinden gelen bekleyenler (izin, soru kartı, düz soru). */
export type TerminalPending = Extract<
  MeetingPending,
  { kind: "izin" | "anket" | "ekran-anket" | "soru" }
>;

/** Çalışanın açtığı, kararı bekleyen onay kartı; kartı açan rolle (ekip kartında Onayla/Düzelt). */
export type TeamApprovalCard = Extract<MeetingPending, { kind: "onay-karti" }> & { role: string };

/** Ekip kartında karttan yanıtlanan bekleyenler: terminal bekleyenleri ve çalışanın onay kartları. */
export type TeamPending = TerminalPending | TeamApprovalCard;

export function teamPending(list: readonly MeetingPending[]): TeamPending[] {
  const out: TeamPending[] = [];
  for (const b of list) {
    if (b.kind === "izin" || b.kind === "anket" || b.kind === "ekran-anket" || b.kind === "soru")
      out.push(b);
    // Onay kartı yalnız bir çalışan açtıysa o çalışanın kartına bağlanır (koordinatörünkü değil).
    else if (b.kind === "onay-karti" && isWorkerId(b.sender.id))
      out.push({ ...b, role: b.sender.id });
  }
  return out;
}

/**
 * Bir çalışan kartında gösterilecek bekleyen: terminali kilitleyen istek (izin, soru) önce gelir,
 * yoksa en eski onay kartı.
 */
export function pendingOfRole(list: readonly TeamPending[], role: string): TeamPending | undefined {
  const own = list.filter((b) => b.role === role);
  const terminal = own.find((b) => b.kind !== "onay-karti");
  if (terminal) return terminal;
  return own.filter((b) => b.kind === "onay-karti").sort((a, b) => a.time.localeCompare(b.time))[0];
}

/** Bekleyenin karttaki kimliği: ekran anketinde soru değişince (sıradaki soru) yeni bekleyen sayılır. */
export function cardIdentity(b: TeamPending): string {
  return b.kind === "ekran-anket" ? `${b.anahtar}|${b.kart.question?.text ?? "gozden"}` : b.anahtar;
}

/** Karttan tek dokunuşla verilebilen cevap: düğme etiketi ve /api/meeting/answer gövdesi. */
export interface CardOption {
  label: string;
  /** Tam metin (ipucu). */
  description?: string;
  body: object;
  /** Birincil (izin ver) mi, ret mi. */
  kind: "evet" | "diger" | "ret";
}

/** İzin seçeneği metnini kısa Türkçe etikete çevirir (Toplantı kartıyla aynı kural). */
type PermissionLabel = (text: string) => {
  label: string;
  kind: "evet" | "hep" | "hayir" | "diger";
};

/**
 * Kartta tek dokunuşla gönderilen seçenekler. Anket (AskUserQuestion, konuşma kaydından) kartta
 * adım adım seçilir (anketAdimi); düz soru metin alanıyla, onay kartı Onayla/Düzelt ile yanıtlanır.
 *
 * İzinde kart yalnız tek seferlik "İzin ver" ile "Reddet"i verir (2026-11-19): kalıcı seçenekler
 * ("bir daha sorma", "bu oturumda hep") yalnız ayrıntı penceresinde. Gövde paneldekiyle aynıdır
 * (aynı seçenek numarası, aynı /api/meeting/answer yolu). İzin ver ile Reddet hep birlikte çıkar
 * (2026-12-03): istem ekrandan okunamadıysa ya da tek seferlik "Yes" seçeneği bulunamadıysa kartta
 * düğme yoktur, kart terminale yönlendirir (KartBekleyen: "Terminalde aç"); tek başına Reddet kalmaz.
 *
 * Ekran anketinde (terminalde açık soru kartı) tek seçimli soru seçenekleri, gözden geçirmede
 * "Cevapları gönder" / "Atla". Çoklu seçimli ekran sorusu kartta işaretlenip "Devam" ile gider.
 */
export function cardOptions(b: TeamPending, permissionLabel: PermissionLabel): CardOption[] {
  if (b.kind === "izin") {
    const select = b.istem?.options ?? [];
    if (b.istem?.variant === "bekletilen-mesaj") {
      // Bekletilen oturumlar arası mesaj: İlet, Her zaman ilet (kullanıcı istedi, 2026-11-26: kartta
      // bir kez seçilince bu oturuma sonraki mesajlar onaysız gelir), Reddet.
      const body = (selection: number | "ret") => ({
        kind: "izin",
        role: b.role,
        time: b.time,
        choice: selection,
      });
      const no = (n: number) => select.find((s) => s.no === n);
      const forward = no(1);
      const always = no(3);
      if (!forward) return [];
      return [
        {
          label: teamLibText.forward,
          description: forward.text,
          kind: "evet" as const,
          body: body(1),
        },
        ...(always
          ? [
              {
                label: teamLibText.alwaysForward,
                description: always.text,
                kind: "diger" as const,
                body: body(3),
              },
            ]
          : []),
        { label: teamLibText.reddet, kind: "ret", body: body("ret") },
      ];
    }
    const yes = select.find((s) => permissionLabel(s.text).kind === "evet");
    const no = select.find((s) => permissionLabel(s.text).kind === "hayir");
    const body = (selection: number | "ret") => ({
      kind: "izin",
      role: b.role,
      time: b.time,
      choice: selection,
    });
    if (!yes) return [];
    return [
      {
        label: permissionLabel(yes.text).label,
        description: yes.text,
        kind: "evet" as const,
        body: body(yes.no),
      },
      { label: "Reddet", kind: "ret", body: body(no?.no ?? "ret") },
    ];
  }
  if (b.kind === "ekran-anket") {
    const s = b.kart.question;
    const body = (answer: object) => ({
      kind: "ekran-anket",
      role: b.role,
      time: b.time,
      question: s?.text ?? null,
      answer,
    });
    if (!s)
      return [
        { label: teamLibText.sendAnswers, kind: "evet", body: body({ action: "gonder" }) },
        { label: teamLibText.skip, kind: "ret", body: body({ action: "atla" }) },
      ];
    if (s.multi) return [];
    return s.options.map((o) => ({
      label: o.label,
      description: o.description || undefined,
      kind: "diger",
      body: body({ action: "sec", choice: [o.no] }),
    }));
  }
  return [];
}

/** Ekran anketinde çoklu seçimli sorunun "Devam" gövdesi (işaretli seçenek numaralarıyla). */
export function screenMultiBody(
  b: Extract<TeamPending, { kind: "ekran-anket" }>,
  selection: readonly number[],
): object {
  return {
    kind: "ekran-anket",
    role: b.role,
    time: b.time,
    question: b.kart.question?.text ?? null,
    answer: { action: "sec", choice: [...selection].sort((x, y) => x - y) },
  };
}

/** Anketin kartta sıradaki adımı: kaçıncı soru, seçenekleri; hepsi cevaplandıysa null. */
export function surveyStep(
  b: Extract<TeamPending, { kind: "anket" }>,
  answered: number,
): { no: number; total: number; question: TeamSurveyQuestion } | null {
  const question = b.questions[answered];
  return question ? { no: answered + 1, total: b.questions.length, question: question } : null;
}

/** Anketin gönderim gövdesi (paneldekiyle aynı: /api/meeting/answer, soru sırasıyla seçim dizinleri). */
export function surveyBody(
  b: Extract<TeamPending, { kind: "anket" }>,
  answers: readonly SurveyAnswer[],
): object {
  return { kind: "anket", role: b.role, time: b.time, answers: [...answers] };
}

/** Kart sırası: koordinatör, sonra çalışanlar numarayla (sayı Ayarlar'dan değişir; liste tutulmaz). */
const order = (role: string): number =>
  role === "koordinator" ? 0 : isWorkerId(role) ? Number(role.slice("calisan".length)) : 99;

/** Ekip bekleyenleri kart sırasıyla (çalışan → çalışan); kart ızgarası ve şeritle aynı sıra. */
export function cardsInOrder<T extends { role: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => order(a.role) - order(b.role));
}

/**
 * Üst çubuktaki düğme. Adla yalnız kartı bekleyen çalışanlar yazılır (kartlarla aynı kişiler, aynı
 * sıra): "çalışan izin istiyor", "çalışan ve çalışan bekliyor", "çalışan adları +1 bekliyor". Onay kartı ve
 * koordinatör işleri adla değil sayıyla eklenir: "çalışan bekliyor · 1 onay", yalnız onlar varsa "1 onay
 * bekliyor". Hiç bekleyen yoksa null.
 */
export function pendingButtonText(
  team: readonly TeamPending[],
  items: readonly { key: string; kind?: string }[],
): string | null {
  // Onay kartları adla değil sayıyla yazılır (aşağıda "diger" içinde).
  const ordered = cardsInOrder(team.filter((b) => b.kind !== "onay-karti"));
  // Model eki düğmede yazılmaz: "çalışan (Fable 5.2)" → "çalışan" (şeritteki gibi).
  const names = [...new Set(ordered.map((b) => b.sender.name.replace(/ \(.*\)$/, "")))];
  const teamKey = new Set(ordered.map((b) => b.anahtar));
  const other = items.filter((o) => !teamKey.has(o.key));
  const otherText = other.length
    ? teamLibText.pendingOther(
        other.length,
        other.every((o) => o.kind === "onay-karti"),
      )
    : "";
  if (!names.length) return otherText ? teamLibText.pendingOtherOnly(otherText) : null;
  let name: string;
  if (names.length === 1) {
    const types = new Set(ordered.map((b) => b.kind));
    name = teamLibText.pendingOne(names[0]!, types.size === 1 && types.has("izin"));
  } else if (names.length === 2) name = teamLibText.pendingTwo(names[0]!, names[1]!);
  else name = teamLibText.pendingMany(names[0]!, names[1]!, names.length - 2);
  return otherText ? `${name} · ${otherText}` : name;
}

/** Pencere başlığı: bekleyen varsa "(2) Workspace". */
export function windowTitle(name: string, number: number): string {
  return number > 0 ? `(${number}) ${name}` : name;
}

/** Kartın alt satırı: "5 dk bekliyor". */
export function shortWaiting(time: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(time)) / 60_000));
  if (minutes < 1) return teamLibText.justNow;
  if (minutes < 60) return teamLibText.minutesWaiting(minutes);
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? teamLibText.hoursWaiting(hours)
    : teamLibText.dayWaiting(Math.floor(hours / 24));
}
