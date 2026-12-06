/**
 * Akan yanıtta yeni gelen metnin belirmesi (Claude Desktop hissi): her güncellemede gelen parça
 * soluktan tam opaklığa geçer, parçanın içindeki kelimeler soldan sağa sırayla başlar.
 *
 * Konumlar "basılan düz metin" karakterleriyle sayılır (Markdown işaretleri hariç). Yalnız opaklık
 * animasyonu kullanılır (.akis-kelime, globals.css); düzen yeniden hesaplanmaz. Süre dolan parça
 * düz metne döner, span sayısı akışın son ~0,6 sn'siyle sınırlı kalır.
 */
import { DURATION } from "@/lib/motion";

/** Tek kelimenin belirme süresi; .akis-kelime (globals.css) süresini satır içi bu değerle ezer. */
export const APPEARING_MS = DURATION.orta;
/** Bir parçanın kelimeleri en fazla bu süreye yayılır (iki güncelleme arası aralık kadar). */
export const SPREAD_MAX_MS = 240;

export type FlowPart = {
  /** Basılan metinde parçanın başladığı konum. */
  bas: number;
  /** Parçanın geldiği an (performance.now). */
  zaman: number;
  /** Kelimelerin dağıtıldığı süre. */
  spread: number;
  /** Parçanın yaklaşık uzunluğu (kaynak metin farkı); kelime gecikmesinin oranı için. */
  length: number;
};

/** Tek bir çizim boyunca metin parçalarını sırayla sayan durum. */
export type FlowCounter = {
  konum: number;
  pieces: FlowPart[];
  simdi: number;
};

export type AppearingPart = { metin: string; bas: number; delay?: number };

const young = (p: FlowPart, now: number) => now - p.zaman < p.spread + APPEARING_MS;

/** Sayaçtaki genç parçalar (süresi dolanlar atılır). */
export function youngParts(pieces: FlowPart[], now: number): FlowPart[] {
  return pieces.filter((p) => young(p, now));
}

/**
 * Bir düz metin parçasını sayaçtaki konumundan itibaren böler: eski kısım tek düz parça,
 * genç parçalara düşen kelimeler `gecikme` (CSS animation-delay, ms; eksi = başlamış) alır.
 * Sayacın konumunu metin uzunluğu kadar ilerletir.
 */
export function splitForReveal(text: string, counter: FlowCounter): AppearingPart[] {
  const start = counter.konum;
  counter.konum += text.length;
  const { pieces, simdi: now } = counter;
  if (!text || pieces.length === 0 || start + text.length <= pieces[0]!.bas) {
    return [{ metin: text, bas: start }];
  }
  const result: AppearingPart[] = [];
  const addPlain = (m: string, b: number) => {
    const last = result.at(-1);
    if (last && last.delay === undefined) last.metin += m;
    else result.push({ metin: m, bas: b });
  };
  // Kelime + ardındaki boşluk birlikte; baştaki boşluk ayrı.
  const word = /\s+|\S+\s*/g;
  let m: RegExpExecArray | null;
  while ((m = word.exec(text))) {
    const location = start + m.index;
    // Bu kelimenin düştüğü parça: başı konumdan küçük-eşit olan son parça.
    let part: FlowPart | undefined;
    for (const p of pieces) {
      if (p.bas <= location) part = p;
      else break;
    }
    if (!part) {
      addPlain(m[0], location);
      continue;
    }
    const ratio = Math.min(1, (location - part.bas) / Math.max(1, part.length));
    const age = now - (part.zaman + part.spread * ratio);
    if (age >= APPEARING_MS) addPlain(m[0], location);
    else result.push({ metin: m[0], bas: location, delay: Math.round(-age) || 0 });
  }
  return result;
}

export type FlowTrace = {
  /** Önceki çizimde basılan toplam uzunluk; null = henüz çizilmedi. */
  pressed: number | null;
  /** Önceki çizimdeki kaynak metin uzunluğu. */
  kaynak: number;
  lastTime: number;
  pieces: FlowPart[];
  /** Bu bileşen ömründe metin aktı mı (akış bitince de akan görünüm korunur). */
  flowed: boolean;
};

export const newTrace = (): FlowTrace => ({
  pressed: null,
  kaynak: 0,
  lastTime: 0,
  pieces: [],
  flowed: false,
});

/**
 * Bu çizimde kullanılacak parça listesi: akarken önceki çizimden bu yana gelen metin, şimdi gelen
 * yeni bir parça olarak eklenir (henüz ize yazılmaz; çizim işlenince `iziIsle` yazar).
 */
export function drawingParts(
  trace: FlowTrace,
  sourceLength: number,
  flowing: boolean,
  now: number,
): { pieces: FlowPart[]; yeni: FlowPart | null } {
  const pieces = youngParts(trace.pieces, now);
  if (!flowing) return { pieces, yeni: null };
  const start = trace.pressed ?? 0;
  const diff = sourceLength - trace.kaynak;
  if (diff <= 0) return { pieces, yeni: null };
  const interval = trace.lastTime ? now - trace.lastTime : SPREAD_MAX_MS;
  const newValue: FlowPart = {
    bas: start,
    zaman: now,
    spread: Math.max(0, Math.min(SPREAD_MAX_MS, interval)),
    length: diff,
  };
  return { pieces: [...pieces.filter((p) => p.bas < start), newValue], yeni: newValue };
}

/** Çizim işlendikten sonra izi günceller. */
export function processTrace(
  trace: FlowTrace,
  pressed: number,
  sourceLength: number,
  newValue: FlowPart | null,
  now: number,
  flowing = false,
): void {
  if (flowing) trace.flowed = true;
  let pieces = youngParts(trace.pieces, now);
  if (newValue) {
    pieces = [...pieces.filter((p) => p.bas < newValue.bas), newValue];
    trace.lastTime = newValue.zaman;
  }
  // Metin kısaldıysa (işaret gizlendi vb.) artık var olmayan konumdaki parçalar atılır.
  trace.pieces = pieces.filter((p) => p.bas < pressed);
  trace.pressed = pressed;
  trace.kaynak = sourceLength;
}
