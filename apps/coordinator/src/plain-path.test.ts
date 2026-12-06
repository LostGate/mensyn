// PATH sadeleştirme: yinelenenler (harf ve eğik çizgi farkı dahil) atılır, sıra korunur.
import { describe, expect, it } from "vitest";
import { plainEnvironment, plainPath } from "./plain-path";

describe("sadePath", () => {
  it("yinelenen ve boş girdileri atar, ilk yazımı ve sırayı korur", () => {
    expect(plainPath("C:\\a;c:/A/;C:\\b;;C:\\a\\;C:\\c", ";", true)).toBe("C:\\a;C:\\b;C:\\c");
    expect(plainPath("/x:/y:/x", ":", false)).toBe("/x:/y");
  });

  it("şişmiş PATH cmd sınırının altına iner; Path/PATH tek anahtar olur", () => {
    const part = Array.from({ length: 20 }, (_, i) => `C:\\araclar\\${i}\\bin`).join(";");
    const bloated = Array.from({ length: 40 }, () => part).join(";");
    expect(bloated.length).toBeGreaterThan(8191);
    const env = plainEnvironment({ Path: bloated, PATH: "C:\\ek", HOME: "h" });
    const keys = Object.keys(env).filter((k) => k.toUpperCase() === "PATH");
    expect(keys).toHaveLength(1);
    expect(env[keys[0]!]!.length).toBeLessThan(1000);
    expect(env.HOME).toBe("h");
  });
});
