// Seslendirme: her satır kendi sahnesinin başına göre yerleşir (satır zamanları src/vo-lines.ts).
// Satırın önüne 0,08 sn, arkasına bir sonraki satıra çarpmayacak kadar (en çok 0,35 sn) pay bırakılır.
import type React from "react";
import { Sequence, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { FPS, SCENES } from "./timing";
import { VO_FILE, VO_LINES } from "./vo-lines";

/** Her satırın sahnesi ve sahne başından gecikmesi (sn). Sıra VO_LINES ile aynı. */
const PLACE: { scene: keyof typeof SCENES; delay: number }[] = [
  { scene: "team", delay: 1.15 }, // gönder tıkı ve dağılma sesinden sonra; "One prompt" yazısıyla
  { scene: "outputs", delay: 0.3 },
  { scene: "inbox", delay: 0.95 }, // sonuç kartı gelen kutusuna düştüğü an
  { scene: "phone", delay: 1.4 }, // bildirim geldikten hemen sonra; dokunuştan önce biter
  { scene: "themes", delay: 0.25 },
  { scene: "brain", delay: 0.2 },
  { scene: "end", delay: 0.55 }, // "Mensyn" yazı logosu açılırken
];

const PRE = 0.08;
const POST = 0.35;

export const VO_CLIPS = VO_LINES.map((l, i) => {
  const next = VO_LINES[i + 1];
  const from = l.s - PRE;
  const to = Math.min(l.e + POST, next ? next.s - PRE : l.e + POST);
  const at = SCENES[PLACE[i].scene].from + Math.round(PLACE[i].delay * FPS);
  return {
    text: l.text,
    /** filmde satırın ilk sesinin karesi */
    at,
    trimBefore: Math.max(0, Math.round(from * FPS)),
    len: Math.round((to - Math.max(0, from)) * FPS),
  };
});

export const Voiceover: React.FC = () => (
  <>
    {VO_CLIPS.map((c, i) => (
      <Sequence
        key={i}
        name={`vo ${i + 1} · ${c.text.slice(0, 28)}`}
        from={c.at - Math.round(PRE * FPS)}
        durationInFrames={c.len}
      >
        <Audio src={staticFile(VO_FILE)} trimBefore={c.trimBefore} trimAfter={c.trimBefore + c.len} />
      </Sequence>
    ))}
  </>
);
