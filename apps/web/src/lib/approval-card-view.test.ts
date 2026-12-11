import { describe, expect, it } from "vitest";
import { parseShortStat } from "./approval-card-view";

describe("parseShortStat", () => {
  it("dosya, ekleme ve silme sayılarını okur", () => {
    expect(parseShortStat(" 18 files changed, 977 insertions(+), 140 deletions(-)\n")).toEqual({
      dosya: 18,
      ekleme: 977,
      silme: 140,
    });
  });

  it("tekil biçimleri ve eksik kısımları okur", () => {
    expect(parseShortStat(" 1 file changed, 1 insertion(+)")).toEqual({
      dosya: 1,
      ekleme: 1,
      silme: 0,
    });
    expect(parseShortStat(" 2 files changed, 3 deletions(-)")).toEqual({
      dosya: 2,
      ekleme: 0,
      silme: 3,
    });
  });

  it("değişiklik yoksa null", () => {
    expect(parseShortStat("")).toBeNull();
  });
});
