import { describe, expect, it } from "vitest";
import { MODEL_IDS, modelFor, modelLabel } from "./models";

const none = { MODEL_COORDINATOR: "", MODEL_WORKER: "" };

describe("rol başına model", () => {
  it("Direktör'ün tablosu", () => {
    expect(modelFor("coordinator", none)).toBe(MODEL_IDS.opus);
    expect(modelFor("research_analyst", none)).toBe(MODEL_IDS.sonnet55);
    expect(modelFor("operations_assistant", none)).toBe(MODEL_IDS.sonnet55);
    expect(modelFor("creative_designer", none)).toBe(MODEL_IDS.opus);
    expect(modelFor("mechanical_engineer", none)).toBe(MODEL_IDS.opus);
    expect(modelFor("qa_engineer", none)).toBe(MODEL_IDS.opus);
  });

  it("ortam değişkeni yalnızca koordinatör ve Yazılım Mühendisi için geçerli", () => {
    const env = { MODEL_COORDINATOR: "x", MODEL_WORKER: "opus" };
    expect(modelFor("coordinator", env)).toBe("x");
    expect(modelFor("software_engineer", env)).toBe("opus");
    expect(modelFor("research_analyst", env)).toBe(MODEL_IDS.sonnet55);
    expect(modelLabel(MODEL_IDS.fable)).toBe("Fable 5.1");
  });
});
