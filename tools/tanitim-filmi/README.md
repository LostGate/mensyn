# Mensyn launch film (Remotion)

A 46 s product film for Mensyn, in 16:9 (`Mensyn169`) and 9:16 (`Mensyn916`). The app's real UI is
rebuilt in React with the real theme tokens, fonts and English UI strings (no screen recording).
The sound is an English voiceover, sound effects tied to on-screen motion and a very quiet music bed
(`src/music.tsx`: about 22 dB under the voice while it speaks, about 15 dB under it between lines).
Scene boundaries are defined on a 127 BPM beat grid (`src/timing.ts`); voiceover lines sit at scene starts.

This folder is deliberately **not** an npm workspace, so video dependencies stay out of the app.

```bash
cd tools/tanitim-filmi
npm install
node scripts/prepare-sfx.mjs                       # sound effects into public/sfx (needs ffmpeg)
node scripts/prepare-music.mjs                     # music bed into public/music/bed.wav (needs ffmpeg)
ELEVENLABS_API_KEY=… node scripts/voiceover.mjs sarah EXAVITQu4vr4xnSDxMaL   # voiceover from vo/script.txt
node scripts/vo-prepare.mjs sarah                  # public/vo/sarah.wav + src/vo-lines.ts
npm run studio                                     # preview
npm run render:yatay                               # out/mensyn-tanitim-16x9.mp4
npm run render:dikey                               # out/mensyn-tanitim-9x16.mp4
node scripts/stills.mjs Mensyn169 out/stills 0,454,907 0.5   # contact-sheet frames
```

- **Logo:** `src/logo/` (paths from `deliverables/mensyn-logo-v2`, regenerated with `scripts/gen-logo-paths.mjs`), clay `#D97757`.
- **GitHub URL:** pass `--props='{"githubUrl":"github.com/org/mensyn"}'`; empty shows "Open source on GitHub".
- **Voiceover:** ElevenLabs "Sarah" (`eleven_multilingual_v2`). Audio is not committed; a new take will not be
  byte-identical, so re-run `vo-prepare.mjs` after generating one.
- **Sound effects:** Mixkit (Sound Effects Free License), not committed; list in `scripts/prepare-sfx.mjs`.
- **Music:** Mixkit "Relaxation 05" by Lily J (Stock Music Free License: web, social and YouTube; no TV/radio,
  DVD or games), not committed. Render one track alone with `--props='{"stem":"music"}'` (also `vo`, `sfx`).
- **Agent faces:** `public/faces/*.png` are crops of the app's own 3D agent face (`apps/web/public/yuz3b`).
