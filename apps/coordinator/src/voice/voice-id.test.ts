// Sesli modda tek ses: eski arayüz seçimi ya da ortam değişkeni sesi değiştirmez.
import { afterEach, describe, expect, it } from "vitest";
import { VOICE_ID, voiceId } from "./elevenlabs";

const oldEnv = process.env.ELEVENLABS_VOICE_ID;
afterEach(() => {
  if (oldEnv === undefined) delete process.env.ELEVENLABS_VOICE_ID;
  else process.env.ELEVENLABS_VOICE_ID = oldEnv;
});

describe("sesKimligi", () => {
  it("her zaman tek sesi döner", () => {
    delete process.env.ELEVENLABS_VOICE_ID;
    expect(voiceId()).toBe(VOICE_ID);
    process.env.ELEVENLABS_VOICE_ID = "Vbx8qgYYdsXg0blBt1S8";
    expect(voiceId()).toBe("cgSgspJ2msm6clMCkdW9");
  });
});
