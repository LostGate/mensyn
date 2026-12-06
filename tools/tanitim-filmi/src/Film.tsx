// Ana film: ses seslendirme (voiceover.tsx), harekete bağlı efektler (sfx.tsx) ve çok kısık müzik zemininden (music.tsx) oluşur.
// Zaman birimi hâlâ timing.ts'teki vuruş (127 BPM ızgarası), sahne sınırları onunla tanımlı.
import type React from "react";
import { AbsoluteFill, Sequence, useVideoConfig } from "remotion";
import { ApproveScene } from "./scenes/Approve";
import { BrainScene } from "./scenes/BrainScene";
import { EndScene } from "./scenes/End";
import { InboxScene } from "./scenes/Inbox";
import { OutputsScene } from "./scenes/Outputs";
import { TeamScene } from "./scenes/Team";
import { ThemesScene } from "./scenes/Themes";
import { Music } from "./music";
import { Sfx } from "./sfx";
import { SCENES as S } from "./timing";
import { Voiceover } from "./voiceover";
import "./fonts";

export type FilmProps = {
  /** GitHub adresi belli olunca buraya yazılır (ör. "github.com/org/mensyn"); boşken yalnız "Open source on GitHub". */
  githubUrl: string;
  /** Ses ölçümü için tek iz: "vo" seslendirme, "sfx" efektler, "music" müzik. Boşken hepsi. */
  stem?: "vo" | "sfx" | "music";
};

export const Film: React.FC<FilmProps> = ({ githubUrl, stem }) => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#0c0c0c" }}>
      <Sequence name="Kanca + ekip" from={S.team.from} durationInFrames={S.team.to - S.team.from} premountFor={fps}>
        <TeamScene />
      </Sequence>
      <Sequence name="Çıktılar" from={S.outputs.from} durationInFrames={S.outputs.to - S.outputs.from} premountFor={fps}>
        <OutputsScene />
      </Sequence>
      <Sequence name="Gelen kutusu" from={S.inbox.from} durationInFrames={S.inbox.to - S.inbox.from} premountFor={fps}>
        <InboxScene />
      </Sequence>
      <Sequence name="Telefondan onay" from={S.phone.from} durationInFrames={S.phone.to - S.phone.from} premountFor={fps}>
        <ApproveScene />
      </Sequence>
      <Sequence name="Temalar" from={S.themes.from} durationInFrames={S.themes.to - S.themes.from} premountFor={fps}>
        <ThemesScene />
      </Sequence>
      <Sequence name="Brain" from={S.brain.from} durationInFrames={S.brain.to - S.brain.from} premountFor={fps}>
        <BrainScene />
      </Sequence>
      <Sequence name="Kapanış" from={S.end.from} durationInFrames={S.end.to - S.end.from} premountFor={fps}>
        <EndScene githubUrl={githubUrl} />
      </Sequence>
      {!stem || stem === "vo" ? <Voiceover /> : null}
      {!stem || stem === "sfx" ? <Sfx /> : null}
      {!stem || stem === "music" ? <Music /> : null}
    </AbsoluteFill>
  );
};
