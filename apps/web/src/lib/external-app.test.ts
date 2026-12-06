import { describe, expect, it } from "vitest";
import { shortcutPath } from "./external-app";

describe("dış uygulama kısayolu", () => {
  it("Video Lab, install.ps1'in yazdığı Başlat menüsü kısayoluna gider; bilinmeyen ad reddedilir", () => {
    const env = { APPDATA: "C:/Users/m/AppData/Roaming" };
    expect(shortcutPath("video-projesi", env)?.replace(/\\/g, "/")).toBe(
      "C:/Users/m/AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Video Lab.lnk",
    );
    expect(shortcutPath("../../evil", env)).toBeNull();
    expect(shortcutPath("toString", env)).toBeNull();
    expect(shortcutPath("video-projesi", {})).toBeNull();
  });
});
