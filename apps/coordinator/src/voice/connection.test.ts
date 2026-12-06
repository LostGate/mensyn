import { describe, expect, it } from "vitest";
import { parseVoiceMessage } from "./connection";

describe("parseSesMessage", () => {
  it("bilinen istemci iletilerini kabul eder, gerisini atar", () => {
    expect(parseVoiceMessage('{"t":"basla"}')).toEqual({ t: "basla" });
    expect(parseVoiceMessage('{"t":"kes","fazla":1}')).toEqual({ t: "kes" });
    expect(parseVoiceMessage('{"t":"olcum","ilkSesMs":812.4}')).toEqual({
      t: "olcum",
      ilkSesMs: 812.4,
    });
    expect(parseVoiceMessage('{"t":"olcum","ilkSesMs":"x"}')).toBeNull();
    expect(parseVoiceMessage('{"t":"dogrulama","acik":true}')).toEqual({
      t: "dogrulama",
      acik: true,
    });
    expect(parseVoiceMessage('{"t":"konusmaci","uygun":false,"benzerlik":0.1}')).toEqual({
      t: "konusmaci",
      uygun: false,
      benzerlik: 0.1,
    });
    expect(parseVoiceMessage('{"t":"konusmaci","uygun":true}')).toEqual({
      t: "konusmaci",
      uygun: true,
      benzerlik: null,
    });
    expect(parseVoiceMessage('{"t":"gonder"}')).toBeNull();
    expect(parseVoiceMessage("bozuk")).toBeNull();
  });
});
