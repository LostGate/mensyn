import { describe, expect, it } from "vitest";
import {
  STALE_MS,
  modelDisplayName,
  modelKey,
  extractModels,
  defaultModel,
} from "./team-models";

const now = Date.parse("2026-11-24T12:00:00.000Z");
const fresh = new Date(now - 2000).toISOString();

describe("model etiketi verisi", () => {
  it("kayıttaki gerçek modeller: çalışanlar, genel ve proje koordinatörleri", () => {
    expect(
      extractModels(
        {
          guncellendi: fresh,
          uyeler: {
            koordinator: { model: "claude-fable-5-2" },
            calisan1: { model: "claude-opus-5-5" },
            calisan6: { model: "claude-fable-5-2" },
            calisan2: {},
          },
          koordinatorModelleri: { genel: "claude-fable-5-2", "eski-oyun": "claude-opus-5-5" },
        },
        now,
      ),
    ).toEqual({
      "koordinator@genel": "claude-fable-5-2",
      "koordinator@eski-oyun": "claude-opus-5-5",
      calisan1: "claude-opus-5-5",
      calisan6: "claude-fable-5-2",
    });
  });

  it("bayat ya da boş kayıt: hiç gerçek model yok (etiket yapılandırmaya döner)", () => {
    const old = new Date(now - STALE_MS - 1).toISOString();
    expect(
      extractModels({ guncellendi: old, uyeler: { calisan1: { model: "x" } } }, now),
    ).toEqual({});
    expect(extractModels(null, now)).toEqual({});
  });

  it("yapılandırmadaki model: genel Opus 5.5, proje koordinatörü Opus 5.5, Mochi Fable 5.2", () => {
    expect(defaultModel(modelKey("koordinator", null))).toBe("claude-opus-5-5");
    expect(defaultModel(modelKey("koordinator", "eski-oyun"))).toBe("claude-opus-5-5");
    expect(defaultModel("calisan6")).toBe("claude-fable-5-2");
    expect(defaultModel("calisan1")).toBe("claude-opus-5-5");
    expect(defaultModel("yok")).toBeUndefined();
    expect(modelKey("koordinator", "workspace")).toBe("koordinator@genel");
  });

  it("etiket adı: bilinen kimlik okunur ad, bilinmeyen öneksiz kimlik", () => {
    expect(modelDisplayName("claude-fable-5-2")).toBe("Fable 5.2");
    expect(modelDisplayName("claude-opus-5-5")).toBe("Opus 5.5");
    expect(modelDisplayName("claude-mythos-5-2")).toBe("mythos-5-2");
    expect(modelDisplayName(undefined)).toBeNull();
  });

  it("güncel alan adlı kayıt (updated / members / coordinatorModels) okunur", () => {
    const now = Date.parse("2026-12-05T10:00:00Z");
    expect(
      extractModels(
        {
          updated: new Date(now - 5_000).toISOString(),
          members: {
            koordinator: { model: "claude-opus-5-5" },
            calisan6: { model: "claude-fable-5-2" },
            calisan8: { model: "claude-haiku-5-5" },
          },
          coordinatorModels: { "robot-projesi": "claude-opus-5-5" },
        },
        now,
      ),
    ).toEqual({
      "koordinator@genel": "claude-opus-5-5",
      calisan6: "claude-fable-5-2",
      calisan8: "claude-haiku-5-5",
      "koordinator@robot-projesi": "claude-opus-5-5",
    });
  });
});
