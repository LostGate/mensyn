import { describe, expect, it } from "vitest";
import { cookieProject, chatProject } from "./last-project";

const upper = "http://127.0.0.1:4100";

describe("sohbetProjesi", () => {
  it("?proje= her zaman geçerli", () => {
    expect(
      chatProject({ param: "video-projesi", referer: `${upper}/onaylar`, cerez: "robot-projesi" }),
    ).toBe("video-projesi");
  });

  it("başka sayfadan dönünce son konuşulan proje seçili gelir", () => {
    expect(
      chatProject({ param: undefined, referer: `${upper}/onaylar`, cerez: "video-projesi" }),
    ).toBe("video-projesi");
    expect(
      chatProject({ param: undefined, referer: `${upper}/durum?proje=x`, cerez: "video-projesi" }),
    ).toBe("video-projesi");
  });

  it("uygulama yeniden açılınca (referer yok) son proje geçerli", () => {
    expect(chatProject({ param: undefined, referer: null, cerez: "video-projesi" })).toBe(
      "video-projesi",
    );
  });

  it("sohbet ekranında Tüm projeler seçilince genel kalır", () => {
    expect(
      chatProject({
        param: undefined,
        referer: `${upper}/?proje=video-projesi`,
        cerez: "video-projesi",
      }),
    ).toBeNull();
  });

  it("genel saklandıysa başka sayfadan dönünce de genel", () => {
    expect(
      chatProject({ param: undefined, referer: `${upper}/onaylar`, cerez: "genel" }),
    ).toBeNull();
  });

  it("bozuk referer yok sayılır", () => {
    expect(chatProject({ param: undefined, referer: "::", cerez: "video-projesi" })).toBe(
      "video-projesi",
    );
  });
});

describe("cerezProje", () => {
  it("geçersiz değer genel sayılır", () => {
    expect(cookieProject(undefined)).toBeNull();
    expect(cookieProject("")).toBeNull();
    expect(cookieProject("genel")).toBeNull();
    expect(cookieProject("../etc")).toBeNull();
    expect(cookieProject("oyun-projesi")).toBe("oyun-projesi");
  });
});

describe("genel koordinatöre katılan proje (Workspace)", () => {
  it("çerezde kalan workspace genel açılır; ses ve bildirim de genele bağlanır", () => {
    expect(cookieProject("workspace")).toBeNull();
    expect(chatProject({ param: undefined, referer: null, cerez: "workspace" })).toBeNull();
  });
});
