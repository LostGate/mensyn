import type React from "react";
import { Composition } from "remotion";
import { Film, type FilmProps } from "./Film";
import { FPS, TOTAL } from "./timing";

const defaults: FilmProps = { githubUrl: "" };

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="Mensyn169"
      component={Film}
      durationInFrames={TOTAL}
      fps={FPS}
      width={1920}
      height={1080}
      defaultProps={defaults}
    />
    <Composition
      id="Mensyn916"
      component={Film}
      durationInFrames={TOTAL}
      fps={FPS}
      width={1080}
      height={1920}
      defaultProps={defaults}
    />
  </>
);
