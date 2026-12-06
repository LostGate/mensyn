import { describe, expect, it } from "vitest";
import { ENGLISH_PAGE_NAMES, WORKSPACE_PAGES } from "@workspace/shared";
import { texts, updateTexts, agendaTexts, meetingTexts } from "./strings";

/** metinler içindeki bütün metin değerleri. */
function values(o: unknown, out = new Set<string>()): Set<string> {
  if (typeof o === "string") out.add(o);
  else if (o && typeof o === "object") for (const v of Object.values(o)) values(v, out);
  return out;
}

describe("Güncellemeler önerisindeki sayfa adları", () => {
  const all = values([texts, meetingTexts, updateTexts, agendaTexts]);
  it("modele verilen her sayfa ve sekme adı arayüzde aynen var", () => {
    for (const s of WORKSPACE_PAGES) {
      expect(all, s.ad).toContain(s.ad);
      for (const k of s.sekmeler ?? []) expect(all, k).toContain(k);
    }
  });
  it("İngilizce ad düzeltmeleri yalnız gerçek Türkçe adlara gider", () => {
    for (const tr of Object.values(ENGLISH_PAGE_NAMES)) expect(all, tr).toContain(tr);
  });
});
