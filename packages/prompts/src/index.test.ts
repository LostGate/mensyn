// İstem tohumu kişisel izsiz (genel sürüm Aşama 1): ad, unvan, kök ve çalışan adları kurulumdan dolar.
// Başka bir kurulumla üretilen istemde bugünkü kullanıcının adı, kökü ve ekip adları geçmez.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keyedResolve } from "@workspace/shared/yerlesim";
import { setupCacheReset, teamRoleList, teamPromptValues } from "@workspace/shared";
import { personalPromptValues, loadPrompt, PROMPT_NAMES, renderPrompt } from "./index";

const SEED = resolve(import.meta.dirname, "..");
const ROOT = "D:\\Ekip\\Merkez";
const OLD_NAMES = ["Ali", "Pixel", "Byte", "Nova", "Luna", "Bolt", "Mochi"];

/** terminals.ts `rolePrompt` ile aynı birleştirme (tohum klasöründen). */
function rolePrompt(prompt: string, root = ROOT): string {
  const file = (name: string) => keyedResolve(SEED, "veri/beyin/kurallar", "ekip", name);
  const common = readFileSync(file("ortak.md"), "utf8");
  const own = readFileSync(file(`${prompt}.md`), "utf8");
  return renderPrompt(`${common.trim()}\n\n${own.trim()}\n`, {
    ...teamPromptValues(root),
    isTurleri: `${root}\\veri\\beyin\\kurallar\\is-turleri`,
  });
}

/** Tohumdan üretilen bütün istemler: 7 rol, ham çağrı istemleri, koordinatör sohbet istemi. */
function allPrompts(): string[] {
  return [
    ...teamRoleList().map((r) => rolePrompt(r.prompt)),
    ...PROMPT_NAMES.map((n) => loadPrompt(n)),
    renderPrompt(loadPrompt("chat"), {
      calisma_koku: ROOT,
      sistem_deposu: `${ROOT}\\sistem`,
      ...teamPromptValues(ROOT),
    }),
  ];
}

let data: string;
const oldEnv = { ...process.env };

function writeSetup(
  team: Record<string, unknown>,
  user = { ad: "Deniz", hitap: "Deniz", unvan: "Baş Mühendis" },
): void {
  writeFileSync(
    join(data, "kurulum.json"),
    JSON.stringify({
      surum: 1,
      durum: "hazir",
      kullanici: user,
      dil: "tr",
      yollar: { kok: ROOT },
      ekip: team,
    }),
  );
  setupCacheReset();
}

const NAMES = {
  calisan1: "Ada",
  calisan2: "Bora",
  calisan3: "Cem",
  calisan4: "Defne",
  calisan5: "Ece",
  calisan6: "Fırat",
};

beforeEach(() => {
  data = mkdtempSync(join(tmpdir(), "istem-kurulum-"));
  process.env.SETUP_DATA = data;
  process.env.WORKSPACE_ROOT = ROOT;
  delete process.env.WORKSPACE_SETUP;
});

afterEach(() => {
  for (const k of ["SETUP_DATA", "WORKSPACE_ROOT", "WORKSPACE_SETUP"]) {
    if (oldEnv[k] === undefined) delete process.env[k];
    else process.env[k] = oldEnv[k];
  }
  setupCacheReset();
  rmSync(data, { recursive: true, force: true });
});

describe("istem tohumu kurulumdan dolar", () => {
  it("başka kurulumda bugünkü ad, kök ve çalışan adları geçmez", () => {
    writeSetup({ calisanSayisi: 6, adlar: NAMES, zorIsCalisani: "calisan3" });
    const prompts = allPrompts();
    for (const text of prompts) {
      for (const name of OLD_NAMES) expect(text).not.toMatch(new RegExp(`\\b${name}\\b`));
      expect(text).not.toContain("C:\\Workspace");
      expect(text).not.toMatch(
        /\{\{(hitap|hitapIn|hitapE|unvanParantez|calisanListesi|kok|zorIs\w*)\}\}/,
      );
      expect(text).not.toMatch(/\{\{[#/]/);
    }
    const common = rolePrompt("calisan");
    expect(common).toContain("member of Deniz's (Baş Mühendis) personal AI team");
    expect(common).toContain("display names in order: Ada, Bora, Cem, Defne, Ece, Fırat");
    expect(common).toContain(
      `Root \`${ROOT}\`. Projects live under \`${ROOT}\\projects\\<name>\\\``,
    );
    expect(common).toContain("Reply in the language Deniz writes in");
    expect(common).toContain("Do not send questions to Cem (the Fable agent).");
    const coordinator = rolePrompt("koordinator");
    expect(coordinator).toContain("Cem (`calisan3`) runs on Fable 5.2");
    expect(coordinator).toContain("Give Cem only hard work that needs Fable");
    expect(coordinator).toContain("an idle agent (except Cem, see above);");
    expect(loadPrompt("coordinator")).toContain("Deniz's (Baş Mühendis) personal");
  });

  it("zor iş çalışanı ve unvan yoksa ilgili cümleler düşer, metin bozulmaz", () => {
    writeSetup({ calisanSayisi: 6, adlar: NAMES }, { ad: "Ayşe", hitap: "Ayşe", unvan: "" });
    const coordinator = rolePrompt("koordinator");
    expect(coordinator).not.toContain("Fable agent");
    expect(coordinator).toContain(
      "- **To whom:** an idle agent; otherwise the one with the shortest queue.",
    );
    // Düşen tam satır boş satır bırakmaz.
    expect(coordinator).not.toContain("\n\n- **To whom:**");
    expect(coordinator).toContain("member of Ayşe's personal AI team");
    expect(rolePrompt("calisan")).toContain("Consulted Fable");
    expect(rolePrompt("calisan")).not.toContain("(the Fable agent)");
  });

  it("kök, aynı istemdeki ekip yollarının kökünden gelir", () => {
    writeSetup({ calisanSayisi: 6, adlar: NAMES });
    expect(renderPrompt("{{kok}}", teamPromptValues("E:\\Baska\\"))).toBe("E:\\Baska");
    expect(renderPrompt("{{kok}}", { calisma_koku: "F:\\Kok\\" })).toBe("F:\\Kok");
    expect(renderPrompt("{{kok}}", { kok: "G:\\Acik" })).toBe("G:\\Acik");
    expect(renderPrompt("{{kok}}", {})).toBe(ROOT);
  });

  it("verilen değer kurulumdan önce gelir; eksik yer tutucu hata verir", () => {
    writeSetup({ calisanSayisi: 6, adlar: NAMES });
    expect(renderPrompt("{{hitap}}/{{calisanListesi}}", { hitap: "X" })).toBe(
      "X/Ada, Bora, Cem, Defne, Ece, Fırat",
    );
    expect(() => renderPrompt("{{yok}}", {})).toThrow("İstem yer tutucusu eksik: yok");
    expect(() => renderPrompt("{{#yok}}a{{/yok}}", {})).toThrow("İstem yer tutucusu eksik: yok");
    // loadPrompt yalnız kişisel anahtarları doldurur, gerisi renderPrompt'a kalır.
    expect(loadPrompt("chat")).toContain("{{sistem_deposu}}");
    expect(personalPromptValues().zorIsCalisani).toBe("");
  });

  it("blok: dolu değerde kalır, boşta düşer; satır içi blok satırı korur", () => {
    expect(renderPrompt("a\n{{#x}}satır\n{{/x}}b", { x: "1" })).toBe("a\nsatır\nb");
    expect(renderPrompt("a\n{{#x}}satır\n{{/x}}b", { x: "" })).toBe("a\nb");
    expect(renderPrompt("a\n{{#x}}satır{{/x}}\nb", { x: "" })).toBe("a\nb");
    expect(renderPrompt("ön{{#x}} ara{{/x}};\nb", { x: "" })).toBe("ön;\nb");
  });
});
