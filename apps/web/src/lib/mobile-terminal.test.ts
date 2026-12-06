import { describe, expect, it } from "vitest";
import { teamRoleList } from "@workspace/shared";
import { mobileTerminalAddress, mobileTerminalDirection, KEYS } from "./mobile-terminal";

const specialists = teamRoleList().filter((r) => r.id !== "koordinator");

describe("telefonda ekip terminali", () => {
  it("her uzmanın tek terminal sayfası var; adres tailscale'in /terminal ws yoluyla çakışmaz", () => {
    for (const r of specialists) {
      const a = mobileTerminalAddress(r.id);
      expect(a).toBe(`/ekip/terminal/${r.id}`);
      expect(a.startsWith("/terminal")).toBe(false);
    }
  });
  it("?terminal / ?odak yalnız bilinen uzmanda yönlendirir", () => {
    expect(mobileTerminalDirection("calisan1", specialists)).toBe("/ekip/terminal/calisan1");
    expect(mobileTerminalDirection("mekanik", specialists)).toBe("/ekip/terminal/calisan4"); // eski ad
    expect(mobileTerminalDirection("yok", specialists)).toBeNull();
    expect(mobileTerminalDirection(undefined, specialists)).toBeNull();
  });
  it("izin isteği tuşları: Evet = 1, Hayır = Esc, oklar ANSI", () => {
    const t = Object.fromEntries(KEYS.map((x) => [x.ad, x.veri]));
    expect(t["Evet"]).toBe("1");
    expect(t["Hayır"]).toBe("\x1b");
    expect(t["↑"]).toBe("\x1b[A");
    expect(t["↓"]).toBe("\x1b[B");
    expect(t["Enter"]).toBe("\r");
  });
});
