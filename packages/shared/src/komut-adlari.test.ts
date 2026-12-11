import { describe, expect, it } from "vitest";
import {
  COMMANDS,
  NEW_COMMAND_NAMES,
  oldCommandName,
  commandArgv,
  commandPattern,
  roleResolve,
  newRoleName,
} from "./komut-adlari.mjs";

describe("komutArgv: yeni ad eskiyle aynı iç argümanı verir", () => {
  for (const [old, t] of Object.entries(COMMANDS)) {
    for (const [newSubcommand, oldSubcommand] of Object.entries(t.alt ?? {})) {
      it(`${t.yeni} ${newSubcommand} == ${old} ${oldSubcommand}`, () => {
        expect(commandArgv(t.yeni, [newSubcommand, "x"])).toEqual(
          commandArgv(old, [oldSubcommand, "x"]),
        );
        expect(commandArgv(old, [oldSubcommand, "x"])).toEqual([oldSubcommand, "x"]);
      });
    }
    for (const [newB, oldB] of Object.entries(t.bayrak ?? {})) {
      it(`${t.yeni} … ${newB} == ${old} … ${oldB}`, () => {
        expect(commandArgv(t.yeni, ["a", newB])).toEqual(commandArgv(old, ["a", oldB]));
        expect(commandArgv(t.yeni, ["a", `${newB}=v`])).toEqual(["a", `${oldB}=v`]);
      });
    }
  }
});

describe("komutArgv: örnekler", () => {
  it("work land / calisma teslim, bayraklar ve rol", () => {
    expect(
      commandArgv("work", ["land", "--skip-checks", "--approved", "abc", "--role", "agent-2"]),
    ).toEqual(["teslim", "--kontrol-yok", "--onayli", "abc", "--rol", "calisan2"]);
    expect(commandArgv("work", ["open", "sistem", "konu", "--scope", "apps,packages"])).toEqual([
      "ac",
      "sistem",
      "konu",
      "--alan",
      "apps,packages",
    ]);
  });

  it("throttle run: -- sonrası komuta dokunmaz", () => {
    expect(
      commandArgv("throttle", [
        "run",
        "--label",
        "x",
        "--exits",
        "--",
        "npm",
        "run",
        "--all",
        "list",
      ]),
    ).toEqual(["calistir", "--etiket", "x", "--kapanir", "--", "npm", "run", "--all", "list"]);
    expect(commandArgv("throttle", ["focus", "on", "30"])).toEqual(["odak", "ac", "30"]);
  });

  it("task submit metni değişmez; approval --action değeri", () => {
    expect(commandArgv("task", ["submit", "done", "--id", "4"])).toEqual([
      "teslim",
      "done",
      "--no",
      "4",
    ]);
    expect(commandArgv("approval", ["open", "--action", "publish", "--title", "merge"])).toEqual([
      "ac",
      "--eylem",
      "yayinla",
      "--baslik",
      "merge",
    ]);
  });

  it("team reset all / agent-4; queue auto off; todo move done; roadmap item done", () => {
    expect(commandArgv("team", ["reset", "all"])).toEqual(["sifirla", "hepsi"]);
    expect(commandArgv("team", ["reset", "agent-4", "--json"])).toEqual([
      "sifirla",
      "calisan4",
      "--json",
    ]);
    expect(commandArgv("queue", ["auto", "off"])).toEqual(["otomatik", "kapat"]);
    expect(commandArgv("todo", ["move", "7", "in-progress", "--position", "1"])).toEqual([
      "tasi",
      "7",
      "suruyor",
      "--sira",
      "1",
    ]);
    expect(commandArgv("todo", ["add", "Başlık", "--column", "waiting"])).toEqual([
      "ekle",
      "Başlık",
      "--sutun",
      "bekliyor",
    ]);
    expect(commandArgv("roadmap", ["item", "3", "done"])).toEqual(["madde", "3", "bitti"]);
    expect(commandArgv("roadmap", ["phase", "2", "hold"])).toEqual(["asama", "2", "beklet"]);
    expect(commandArgv("doc", ["text", "lint", "a.md"])).toEqual(["metin", "denetle", "a.md"]);
    expect(commandArgv("doc", ["screenshot", "--theme", "light"])).toEqual([
      "ekran",
      "--tema",
      "acik",
    ]);
  });

  it("bilinmeyen komut aynen döner", () => {
    expect(commandArgv("git", ["status"])).toEqual(["status"]);
  });
});

describe("adlar", () => {
  it("eski ve yeni ad aynı iç ada çözülür", () => {
    for (const [old, newValue] of Object.entries(NEW_COMMAND_NAMES)) {
      expect(oldCommandName(old)).toBe(old);
      expect(oldCommandName(newValue)).toBe(old);
    }
    expect(oldCommandName("ws")).toBeNull();
  });

  it("onay #175: is→task, calisma→work, nazik→throttle, beyin→knowledge, onay→approval", () => {
    expect(NEW_COMMAND_NAMES).toMatchObject({
      is: "task",
      calisma: "work",
      nazik: "throttle",
      beyin: "knowledge",
      onay: "approval",
      ekip: "team",
    });
    expect(COMMANDS.calisma?.alt?.land).toBe("teslim");
  });

  it("rol adı", () => {
    expect(roleResolve("agent-3")).toBe("calisan3");
    expect(roleResolve("calisan3")).toBe("calisan3");
    expect(roleResolve("koordinator")).toBe("koordinator");
    expect(newRoleName("calisan1")).toBe("agent-1");
  });

  it("komutDeseni iki adı da eşler", () => {
    const re = new RegExp(`\\b${commandPattern("calisma", "teslim")}\\b`);
    expect(re.test("cd x && calisma teslim")).toBe(true);
    expect(re.test("cd x && work land --skip-checks")).toBe(true);
    expect(re.test("work open sistem x")).toBe(false);
  });
});
