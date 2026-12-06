// Sohbet öğelerini ekranda çizilecek bloklara toplar (saf):
// - art arda gelen araç çağrıları ve düşünme → tek "çalışma" bloğu (tek satıra katlanır),
// - art arda gelen ekip ara sonuçları ve sistem notları → tek "ekip" bloğu (satır satır katlanır),
// - geri kalan her öğe (kullanıcı, cevap, soru, sonuç, biten iş, ekip sorusu) tek başına.
import type { ChatItem } from "@workspace/shared";
import { isTeamOpen, teamMessage } from "./team-message";

export type StepItem = Extract<ChatItem, { kind: "arac" | "dusunme" }>;
export type SmallItem = Extract<ChatItem, { kind: "ekip" | "sistem" }>;
export type SingleItem = Exclude<ChatItem, { kind: "arac" | "dusunme" }>;

export type ChatBlock =
  | { tur: "oge"; id: string; oge: SingleItem }
  | { tur: "calisma"; id: string; adimlar: StepItem[] }
  | { tur: "ekip"; id: string; ogeler: SmallItem[] };

export function block(items: ChatItem[]): ChatBlock[] {
  const output: ChatBlock[] = [];
  for (const o of items) {
    const last = output.at(-1);
    if (o.kind === "arac" || o.kind === "dusunme") {
      if (last?.tur === "calisma") last.adimlar.push(o);
      else output.push({ tur: "calisma", id: o.id, adimlar: [o] });
    } else if (o.kind === "sistem" || (o.kind === "ekip" && !isTeamOpen(teamMessage(o.text)))) {
      if (last?.tur === "ekip") last.ogeler.push(o);
      else output.push({ tur: "ekip", id: o.id, ogeler: [o] });
    } else if (o.kind === "asistan" && !o.text.trim() && o.done !== false) {
      // boş, bitmiş cevap: çizilmez ve grupları bölmez
    } else output.push({ tur: "oge", id: o.id, oge: o });
  }
  return output;
}

/** Aynı öğeleri aynı sırayla taşıyan iki dizi (memo karşılaştırması için). */
export function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
