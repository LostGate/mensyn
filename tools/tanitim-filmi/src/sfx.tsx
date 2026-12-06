// Ses efektleri: her biri ekrandaki bir harekete bağlı (scripts/prepare-sfx.mjs dosyaları üretir).
// Kayma ve patlama efektlerinin tepe anı ölçüldü; efekt, tepesi hareket karesine denk gelecek kadar önce başlar.
import type React from "react";
import { Sequence, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { PRESS, BURST } from "./scenes/Team";
import { OUT_LEN, SHOTS } from "./scenes/Outputs";
import { b, FPS, SCENES, TOTAL } from "./timing";

/** Efekt içindeki tepe anı (sn, baştaki sessizlik kırpıldıktan sonra; ölçüm: RMS zarfı). */
const PEAK = { air: 0.6, sparkle: 0.85, swell: 1.35, chime: 0.2 } as const;
const sec = (s: number) => Math.round(s * FPS);
/** Efektlerin ortak kazancı: ilk ölçümde efekt izi seslendirmenin 11 LU altındaydı; +3,5 dB ile
 * konuşma üstündeki efektler sesin ~6 dB altına çıkar (ölçüm: data/temp/mensyn-tanitim/vo/mixcheck.py). */
const FX_GAIN = 1.5;

export type Cue = { at: number; name: string; vol: number; len?: number; trim?: number; rate?: number; note: string };

/** Sahne başlangıcına göre vuruş → mutlak kare. */
const at = (scene: keyof typeof SCENES, beat: number) =>
  SCENES[scene].from + b(beat);
/** Geçiş: yumuşak hava sesinin tepesi sahnenin ilk karesine denk gelir. */
const into = (scene: keyof typeof SCENES, vol: number, note: string): Cue => ({
  at: SCENES[scene].from - sec(PEAK.air),
  name: "air",
  vol,
  note,
});

const shot = (i: number) => at("outputs", SHOTS[i]);
const shotEnd = (i: number) => (i + 1 < SHOTS.length ? shot(i + 1) : at("outputs", OUT_LEN) + 30);

// Logo: m 0–31. karede yükselir; noktalar 30, 36, 43, 49. karede oturur (Logo.tsx DOT_ORDER, reveal 70 kare).
const DOT_LAND = [30, 36, 43, 49];

export const CUES: Cue[] = [
  { at: 3, name: "typing", vol: 0.32, trim: sec(0.45), len: b(PRESS) - 9, note: "komut yazılıyor" },
  { at: b(PRESS), name: "click", vol: 0.55, note: "gönder tuşu" },
  { at: b(BURST) - sec(PEAK.sparkle) + 6, name: "sparkle", vol: 0.32, note: "komut altı ajana dağılıyor" },
  into("outputs", 0.3, "ekipten çıktılara geçiş"),
  ...[1, 2, 3, 4, 5].map((i) => ({ at: shot(i), name: "pop", vol: 0.2, note: `çıktı planı ${i + 1}` })),
  { at: Math.round(shot(4) + 0.76 * (shotEnd(4) - shot(4))), name: "check", vol: 0.55, note: "testler geçti" },
  { at: Math.round(shot(5) + 0.42 * (shotEnd(5) - shot(5))), name: "confirm", vol: 0.36, note: "kod birleşti" },
  into("inbox", 0.26, "gelen kutusuna geçiş"),
  { at: at("inbox", 2), name: "notif", vol: 0.42, note: "sonuç kartı gelen kutusuna düşüyor" },
  { at: at("inbox", 7.8), name: "tick", vol: 0.28, note: "Tested. Reviewed. Ready. yazısı" },
  { at: at("inbox", 10.9), name: "click", vol: 0.3, note: "gelen kutusunda kart seçiliyor" },
  into("phone", 0.2, "masaüstü geride kalır, telefon yükselir"),
  { at: at("phone", 2), name: "notif2", vol: 0.32, note: "telefona bildirim" },
  { at: at("phone", 4.7), name: "click", vol: 0.42, note: "bildirime dokunuş" },
  { at: at("phone", 13.1), name: "click", vol: 0.48, note: "Approve'a dokunuş" },
  { at: at("phone", 16), name: "confirm", vol: 0.4, note: "Approved" },
  into("themes", 0.22, "telefon tema sahnesine açılıyor"),
  ...[1, 2, 3, 4, 5].map((k) => ({ at: at("themes", k), name: "tick", vol: 0.32, note: `tema ${k + 1}` })),
  into("brain", 0.18, "Brain'e geçiş"),
  { at: at("brain", 1.2), name: "typing", vol: 0.3, trim: sec(0.45), len: b(1.8), note: "Brain araması yazılıyor" },
  { at: at("brain", 3.4), name: "tick", vol: 0.3, note: "arama sonucu vurgulanıyor" },
  { at: SCENES.end.from + sec(0.9) - sec(PEAK.swell), name: "swell", vol: 0.26, len: sec(4.5), note: "logonun altında ışık" },
  { at: SCENES.end.from + 6 - sec(PEAK.chime), name: "chime", vol: 0.34, note: "m yükseliyor" },
  ...DOT_LAND.map((f, k) => ({
    at: SCENES.end.from + f,
    name: "dot",
    vol: 0.2,
    rate: [1, 1.12, 1.26, 1.4][k],
    note: `logo noktası ${k + 1}`,
  })),
  { at: at("end", 3.2), name: "pop", vol: 0.16, note: "GitHub düğmesi" },
];

/** Oda tonu filmin başında 0,5 sn'de açılır, kapanışta görüntüyle birlikte kararır. */
const RoomTone: React.FC = () => (
  <Audio
    src={staticFile("sfx/room.wav")}
    volume={(f) => Math.min(1, f / sec(0.5), Math.max(0, (TOTAL - 2 - f) / 26))}
  />
);

export const Sfx: React.FC = () => (
  <>
    <RoomTone />
    {CUES.map((c, i) => (
      <Sequence key={i} name={`sfx ${c.name} · ${c.note}`} from={Math.max(0, c.at)} durationInFrames={c.len ?? sec(4)}>
        <Audio src={staticFile(`sfx/${c.name}.wav`)} volume={c.vol * FX_GAIN} trimBefore={c.trim} playbackRate={c.rate} />
      </Sequence>
    ))}
  </>
);
