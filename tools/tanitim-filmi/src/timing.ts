// Film zamanlaması 127 BPM'lik bir vuruş ızgarasında tanımlı (ilk sürüm müziğe kesilmişti; şimdiki müzik
// ritimsiz bir zemin, ızgara zaman birimi olarak kaldı). Seslendirme satırları sahne başlarına yerleşir (voiceover.tsx).
import { Easing, interpolate } from "remotion";

export const FPS = 60;
export const BPM = 127;
/** Bir vuruşun kare sayısı (60 fps'te 28,35). */
export const BEAT = (60 / BPM) * FPS;
/** n. vuruşun karesi (ondalık vuruş olabilir). */
export const b = (n: number) => Math.round(n * BEAT);
/** Film süresi: 94 vuruş = 44,4 sn. */
export const TOTAL = b(94);

export const SCENES = {
  team: { from: b(0), to: b(20) },
  outputs: { from: b(20), to: b(36) },
  inbox: { from: b(36), to: b(48) },
  phone: { from: b(48), to: b(66) },
  themes: { from: b(66), to: b(72) },
  brain: { from: b(72), to: b(80) },
  end: { from: b(80), to: TOTAL },
} as const;

// Zamanlama ailesi (çıta md. 2): iki eğri, üç süre.
export const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);
export const DUR = { fast: 10, mid: 18, slow: 34 } as const;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 0→1 ilerleme; başlangıç karesinden `dur` kare boyunca. */
export const prog = (frame: number, start: number, dur: number = DUR.mid, ease = EASE_OUT) =>
  interpolate(frame, [start, start + dur], [0, 1], { ...clamp, easing: ease });

/** İki değer arası; anahtar kareler ve değerler aynı uzunlukta. */
export const kf = (frame: number, frames: number[], values: number[], ease = EASE_IN_OUT) =>
  interpolate(frame, frames, values, { ...clamp, easing: ease });
