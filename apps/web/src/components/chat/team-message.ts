// Ekip mesajının türü ve tek satırlık özeti (saf). Çalışan mesajları `is` aracının biçimiyle gelir:
// "[proje] [#no] Ara sonuç: …", "[proje] [#no] Soru: …" ya da teslim bloğu ("Bitti: … · Dosyalar: …").
// Sohbette ara sonuç ve not tek satıra katlanır; biten iş ve soru açık görünür.

export type TeamMessageType = "teslim" | "ara" | "soru" | "diger";

export type TeamMessage = {
  tur: TeamMessageType;
  proje?: string;
  no?: number;
  /** Tek satırlık özet (etiketler ve "Ara sonuç:" gibi önek atılmış). */
  ozet: string;
  /** Etiketsiz tam metin. */
  govde: string;
  /** Teslimde "Bitti:" dışındaki satırlar (Kanıt, Çıta, Öz puan…). */
  ayrinti: string[];
};

const LABEL = /^\s*\[([^\]\n]{1,60})\]\s*/;

export function teamMessage(text: string): TeamMessage {
  let body = text;
  let project: string | undefined;
  let no: number | undefined;
  for (let m = LABEL.exec(body); m; m = LABEL.exec(body)) {
    const e = m[1]!;
    if (/^#\d+$/.test(e)) no = Number(e.slice(1));
    else project ??= e;
    body = body.slice(m[0].length);
  }
  body = body.trim();
  const lines = body.split(/\r?\n/).map((s) => s.trim());
  const first = lines.find(Boolean) ?? "";
  const common = {
    ...(project ? { proje: project } : {}),
    ...(no !== undefined ? { no } : {}),
    govde: body,
  };
  const done = lines.find((s) => /^(?:Bitti|Done):/i.test(s));
  if (done) {
    const summary = done
      .replace(/^(?:Bitti|Done):\s*/i, "")
      .split(/\s·\s(?=(?:Dosyalar|Files):)/)[0]!
      .trim();
    return {
      tur: "teslim",
      ozet: summary,
      ayrinti: lines.filter((s) => s && s !== done),
      ...common,
    };
  }
  const search = /^(?:Ara sonuç|Progress):\s*/i.exec(first);
  if (search) return { tur: "ara", ozet: first.slice(search[0].length), ayrinti: [], ...common };
  const question = /^(?:Soru|Question):\s*/i.exec(first);
  if (question)
    return { tur: "soru", ozet: first.slice(question[0].length), ayrinti: [], ...common };
  return { tur: "diger", ozet: first.replace(/^Not:\s*/i, ""), ayrinti: [], ...common };
}

/** Sohbette açık görünen mesaj: biten iş ve soru. Diğerleri tek satıra katlanır. */
export const isTeamOpen = (m: TeamMessage) => m.tur === "teslim" || m.tur === "soru";

/** Teslim metninin ilk cümlesi (tek satır özet; kırpma CSS'te). */
export function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  // Nokta + boşluk + büyük harf/rakam: "v2.1", "örn. x" gibi iç noktalarda bölünmez.
  const m = /^(.+?[.!?…])\s+(?=[A-ZÇĞİÖŞÜ0-9"'(`])/u.exec(flat);
  return m ? m[1]! : flat;
}
