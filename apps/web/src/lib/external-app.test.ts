import { describe, expect, it } from "vitest";
import { externalApps, shortcutPath } from "./external-app";

const texts = { en: "Sketch Pad", tr: "Sketch Pad" };
const app = {
  name: "sketch-pad",
  shortcut: "Sketch Pad.lnk",
  label: texts,
  title: texts,
  missing: texts,
};
const raw = JSON.stringify([
  app,
  { ...app, name: "kotu", shortcut: "../../evil.lnk" },
  { ...app, name: "kotu2", shortcut: "..\\..\\evil.lnk" },
  { name: "eksik" },
]);

describe("dış uygulama kısayolu", () => {
  it("listedeki uygulama Başlat menüsü kısayoluna gider; bilinmeyen ad reddedilir", () => {
    const env = { APPDATA: "C:/Users/m/AppData/Roaming" };
    const apps = externalApps(raw);
    expect(apps.map((a) => a.name)).toEqual(["sketch-pad"]);
    expect(shortcutPath("sketch-pad", env, apps)?.split("\\").join("/")).toBe(
      "C:/Users/m/AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Sketch Pad.lnk",
    );
    expect(shortcutPath("kotu", env, apps)).toBeNull();
    expect(shortcutPath("toString", env, apps)).toBeNull();
    expect(shortcutPath("sketch-pad", {}, apps)).toBeNull();
  });

  it("liste yoksa ya da bozuksa boş (açık kaynak paketi)", () => {
    expect(externalApps(undefined)).toEqual([]);
    expect(externalApps("")).toEqual([]);
    expect(externalApps("{bozuk")).toEqual([]);
    expect(externalApps("{}")).toEqual([]);
  });
});
