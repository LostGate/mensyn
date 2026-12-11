import { describe, expect, it } from "vitest";
import { startupAuth } from "./startup-auth";

const base = {
  auth: "subscription" as const,
  apiKeySet: false,
  backend: null,
  openSourceEdition: true,
};

describe("açılış kimlik kuralı", () => {
  it("açık pakette abonelik + API anahtarı açılışı durdurmaz, uyarır; metin belirli bir planı anmaz", () => {
    const r = startupAuth({ ...base, apiKeySet: true });
    expect(r.fatal).toBeNull();
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("ANTHROPIC_API_KEY");
    expect(r.warnings[0]).not.toMatch(/Max/);
  });

  it("sahibin kurulumunda abonelik + API anahtarı açılışı durdurur", () => {
    const r = startupAuth({ ...base, openSourceEdition: false, apiKeySet: true });
    expect(r.fatal).toContain("ANTHROPIC_API_KEY");
    expect(r.fatal).not.toMatch(/Max/);
  });

  it("apikey kipinde anahtar sorun değil", () => {
    expect(startupAuth({ ...base, auth: "apikey", apiKeySet: true })).toEqual({
      fatal: null,
      warnings: [],
      backend: null,
    });
  });

  it("açık pakette abonelik + CLAUDE_BACKEND=sdk kapalı: cli'ye düşer, uyarır", () => {
    const r = startupAuth({ ...base, backend: "sdk" });
    expect(r.backend).toBeNull();
    expect(r.warnings.join(" ")).toContain("CLAUDE_AUTH=apikey");
  });

  it("açık pakette SDK yalnız apikey ile çalışır", () => {
    expect(startupAuth({ ...base, auth: "apikey", backend: "sdk" }).backend).toBe("sdk");
  });

  it("sahibin kurulumunda CLAUDE_BACKEND=sdk geri dönüş yolu kalır", () => {
    const r = startupAuth({ ...base, openSourceEdition: false, backend: "sdk" });
    expect(r.backend).toBe("sdk");
    expect(r.warnings).toEqual([]);
  });

  it("cli zorlaması her kurulumda geçer", () => {
    expect(startupAuth({ ...base, backend: "cli" }).backend).toBe("cli");
  });
});
