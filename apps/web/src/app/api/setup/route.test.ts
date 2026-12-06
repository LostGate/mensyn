// /api/setup uçtan uca: kurulum.json'a yazar, arayüz dili kaydına geçer, /api/setup-view aynı değeri görür.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { kurulumOnbellekSifirla } from "@workspace/shared/kurulum-yukle";
import { GET as kurulumGet } from "../setup-view/route";
import { GET, PUT } from "./route";

describe("/api/setup", () => {
  let dir: string;
  let data: string;
  let close: () => void;
  const oldEnv = { ...process.env };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-setup-"));
    data = join(dir, "veri");
    mkdirSync(data);
    process.env.SETUP_DATA = data;
    writeFileSync(
      join(data, "kurulum.json"),
      JSON.stringify({
        durum: "hazir",
        kullanici: { ad: "Deniz", unvan: "Mühendis" },
        ekip: { adlar: { calisan1: "Pixel" } },
      }),
    );
    kurulumOnbellekSifirla();
    const o = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    globalThis.__workspaceDb = o.db;
    close = () => o.sqlite.close();
  });
  afterEach(() => {
    globalThis.__workspaceDb = undefined;
    globalThis.__wsDil = undefined;
    process.env = { ...oldEnv };
    kurulumOnbellekSifirla();
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const put = (body: unknown) =>
    PUT(new Request("http://x", { method: "PUT", body: JSON.stringify(body) }));

  it("sözleşme biçiminde okur", async () => {
    const v = await GET().json();
    expect(Object.keys(v).sort()).toEqual(
      [
        "addressAs",
        "language",
        "onboardingDone",
        "ownerName",
        "teamModels",
        "teamNames",
        "title",
        "usageGoals",
        "workerCount",
      ].sort(),
    );
    expect(v).toMatchObject({
      ownerName: "Deniz",
      addressAs: "",
      language: "en",
      onboardingDone: true,
      usageGoals: [],
    });
    expect(Object.keys(v.teamNames)).toEqual([
      "calisan1",
      "calisan2",
      "calisan3",
      "calisan4",
      "calisan5",
      "calisan6",
    ]);
    expect(v.teamNames.calisan1).toBe("Pixel");
  });

  it("yazar, dosyaya ve eski uca yansır, diğer alanlar korunur", async () => {
    const r = await put({
      addressAs: "Deniz Bey",
      language: "tr",
      teamNames: { calisan2: "Byte" },
      usageGoals: ["kod"],
    });
    expect(r.status).toBe(200);
    const v = await r.json();
    expect(v).toMatchObject({
      ownerName: "Deniz",
      addressAs: "Deniz Bey",
      language: "tr",
      usageGoals: ["kod"],
    });
    expect(v.teamNames).toMatchObject({ calisan1: "Pixel", calisan2: "Byte" });

    const file = JSON.parse(readFileSync(join(data, "kurulum.json"), "utf8"));
    expect(file.kullanici).toEqual({ ad: "Deniz", hitap: "Deniz Bey", unvan: "Mühendis" });
    expect(file.dil).toBe("tr");
    expect(await GET().json()).toMatchObject({ language: "tr", addressAs: "Deniz Bey" });
    expect(await kurulumGet().json()).toMatchObject({
      kullanici: { hitap: "Deniz Bey" },
      ekip: { adlar: { calisan2: "Byte" } },
    });
  });

  it("karşılama bitti bayrağı durum alanına yazılır", async () => {
    await put({ onboardingDone: false });
    expect(JSON.parse(readFileSync(join(data, "kurulum.json"), "utf8")).durum).toBe("kurulmadi");
    expect((await GET().json()).onboardingDone).toBe(false);
  });

  it("geçersiz gövdeyi reddeder, dosyaya dokunmaz", async () => {
    const before = readFileSync(join(data, "kurulum.json"), "utf8");
    for (const g of [
      { ownerName: "" },
      { language: "de" },
      { teamNames: { calisan9: "X" } },
      { bilinmeyen: 1 },
      null,
    ]) {
      expect((await put(g)).status).toBe(400);
    }
    expect(readFileSync(join(data, "kurulum.json"), "utf8")).toBe(before);
  });
});
