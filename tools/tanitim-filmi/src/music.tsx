// Çok kısık müzik zemini (sahip notu: "arkaya çok hafif müzik"). Dosya scripts/prepare-music.mjs'ten,
// -14 LUFS. Seslendirme konuşurken sesin ~22 dB altında, satır aralarında ~15 dB altında durur;
// 1,5 sn'den kısa aralarda açılmaz (pompalama olmasın). Başta 1 sn açılır, kapanışta görüntüyle söner.
import type React from "react";
import { staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { FPS, TOTAL } from "./timing";
import { VO_CLIPS } from "./voiceover";
import { VO_LINES } from "./vo-lines";

/** Seslendirme dosyası -16 LUFS; müzik -14 LUFS. Kazançlar dB. */
const UNDER_DB = -24; // konuşma altında: ~-38 LUFS, sesin 22 dB altı
const GAP_DB = -17; // satır arasında: ~-31 LUFS, sesin 15 dB altı
const ATTACK = 0.4 * FPS; // satırdan önce inmeye başlar
const RELEASE = 1.0 * FPS; // satırdan sonra yavaşça açılır
const MIN_GAP = 1.5 * FPS;

const db = (x: number) => Math.pow(10, x / 20);

/** Konuşma aralıkları (kare), kısa aralar birleşik. */
const SPEECH = VO_CLIPS.map((c, i) => [c.at, c.at + Math.round((VO_LINES[i].e - VO_LINES[i].s) * FPS)]).reduce<
  number[][]
>((acc, [s, e]) => {
  const last = acc[acc.length - 1];
  if (last && s - last[1] < MIN_GAP) last[1] = Math.max(last[1], e);
  else acc.push([s, e]);
  return acc;
}, []);

const smooth = (x: number) => x * x * (3 - 2 * x);

/** 0 = açık, 1 = konuşma altında. */
const duck = (f: number) => {
  let d = 0;
  for (const [s, e] of SPEECH) {
    let v = 0;
    if (f >= s && f <= e) v = 1;
    else if (f < s && f > s - ATTACK) v = smooth(1 - (s - f) / ATTACK);
    else if (f > e && f < e + RELEASE) v = smooth(1 - (f - e) / RELEASE);
    d = Math.max(d, v);
  }
  return d;
};

export const musicVolume = (f: number) => {
  const g = db(GAP_DB + (UNDER_DB - GAP_DB) * duck(f));
  const fadeIn = Math.min(1, f / FPS);
  const fadeOut = Math.max(0, Math.min(1, (TOTAL - 2 - f) / (1.5 * FPS)));
  return g * fadeIn * fadeOut;
};

export const Music: React.FC = () => <Audio src={staticFile("music/bed.wav")} volume={musicVolume} />;
