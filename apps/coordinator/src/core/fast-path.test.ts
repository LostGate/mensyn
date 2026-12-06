import { describe, expect, it } from "vitest";
import {
  assessEligibility,
  checkDiff,
  exitReasonText,
  FAST_PATH_MAX_LINES,
  isDocsOnly,
  type EligibilityInput,
  type DiffInput,
} from "./fast-path";

const base: EligibilityInput = {
  size: "kucuk",
  request: "docs/kullanim.md içindeki iki yazım hatasını düzelt",
  title: "Kullanım belgesinde yazım düzeltmesi",
  summary: "docs/kullanim.md'de birkaç satırlık yazım düzeltmesi",
  files: ["docs/kullanim.md"],
  externalEffect: false,
  isSelf: true,
};

const reasonOf = (v: ReturnType<typeof assessEligibility>) => (v.ok ? "ok" : v.reason);

describe("hızlı yol › ön uygunluk (1. kapı)", () => {
  it("küçük, tek dosyalık belge işi uygundur", () => {
    const v = assessEligibility(base);
    expect(v.ok).toBe(true);
    expect(v.ok && v.note).toContain("docs/kullanim.md");
  });

  it("boyut küçük değilse veya bilinmiyorsa ret: boyut", () => {
    expect(reasonOf(assessEligibility({ ...base, size: "orta" }))).toBe("boyut");
    expect(reasonOf(assessEligibility({ ...base, size: "buyuk" }))).toBe("boyut");
    expect(reasonOf(assessEligibility({ ...base, size: null }))).toBe("boyut");
  });

  it("dosya tahmini yoksa, boşsa veya birden çoksa ret: dosya_sayisi (şüphede normal yol)", () => {
    expect(reasonOf(assessEligibility({ ...base, files: undefined }))).toBe("dosya_sayisi");
    expect(reasonOf(assessEligibility({ ...base, files: null }))).toBe("dosya_sayisi");
    expect(reasonOf(assessEligibility({ ...base, files: [] }))).toBe("dosya_sayisi");
    expect(reasonOf(assessEligibility({ ...base, files: ["docs/a.md", "docs/b.md"] }))).toBe(
      "dosya_sayisi",
    );
  });

  it("aynı dosyanın farklı yazımları tek dosya sayılır", () => {
    expect(assessEligibility({ ...base, files: ["docs/a.md", ".\\docs\\a.md"] }).ok).toBe(true);
  });

  it("belirsiz yollar reddedilir: mutlak, '..', joker, klasör, iç içe teslim", () => {
    for (const f of [
      "C:/Workspace/sistem/docs/a.md",
      "/etc/hosts",
      "../other/a.md",
      "docs/*.md",
      "docs/",
      "",
      ".ciktilar/alt/rapor.pdf",
    ]) {
      expect(reasonOf(assessEligibility({ ...base, files: [f] })), f).toBe("dosya_sayisi");
    }
  });

  it("tek teslim dosyası (.ciktilar/<ad>) uygundur", () => {
    expect(assessEligibility({ ...base, files: [".ciktilar/Ozet.pdf"] }).ok).toBe(true);
  });

  it("Workspace deposunda korumalı çekirdek dosyası ret: korumali (protected.ts yeniden kullanılır)", () => {
    for (const f of [
      "apps/coordinator/src/core/limits.ts",
      "apps/coordinator/src/pipeline/qa.ts",
      "scripts/update.ps1",
      "packages/db/src/schema.ts",
      "CLAUDE.md",
      "PLAN.md",
    ]) {
      expect(reasonOf(assessEligibility({ ...base, files: [f] })), f).toBe("korumali");
    }
  });

  it("başka projede CLAUDE.md, PLAN.md, .hafiza/, .env her zaman korumalı; scripts/ değil", () => {
    const other = { ...base, isSelf: false };
    for (const f of ["CLAUDE.md", "alt/PLAN.md", ".memory/technical.md", ".env", ".git/config"]) {
      expect(reasonOf(assessEligibility({ ...other, files: [f] })), f).toBe("korumali");
    }
    expect(assessEligibility({ ...other, files: ["scripts/olcum.py"] }).ok).toBe(true);
  });

  it("dış etki beyanı veya talepteki gönderim/yayın işareti her zaman ret: dis_etki", () => {
    expect(reasonOf(assessEligibility({ ...base, externalEffect: true }))).toBe("dis_etki");
    for (const request of [
      "Düzeltmeyi yap ve push et",
      "Belgeyi GitHub'a yayınla",
      "Sürümü YAYIMLA",
      "Raporu Ahmet'e e-posta ile gönder",
      "npm publish çalıştır",
      "Siteye deploy et",
      "Webhook'a POST isteği at",
      "Dosyayı sunucuya yükle",
      "Slack kanalında paylaş",
    ]) {
      expect(reasonOf(assessEligibility({ ...base, request })), request).toBe("dis_etki");
    }
  });

  it("dış etki özette veya başlıkta geçse de yakalanır", () => {
    expect(reasonOf(assessEligibility({ ...base, summary: "değişiklik sonrası deploy" }))).toBe(
      "dis_etki",
    );
    expect(reasonOf(assessEligibility({ ...base, title: "Release notu gönderimi" }))).toBe(
      "dis_etki",
    );
  });

  it("paket kurulumu işareti veya manifest dosyası ret: paket", () => {
    for (const request of [
      "zod paketini kur",
      "npm i lodash",
      "pip install requests",
      "yeni bir bağımlılık ekle",
      "winget ile araç kur",
    ]) {
      expect(reasonOf(assessEligibility({ ...base, request })), request).toBe("paket");
    }
    for (const f of ["package.json", "apps/web/package.json", "requirements-dev.txt", "go.mod"]) {
      expect(reasonOf(assessEligibility({ ...base, isSelf: false, files: [f] })), f).toBe("paket");
    }
  });

  it("zararsız kelimeler yanlış alarm vermez", () => {
    for (const request of [
      "pipeline/execute.ts yorumundaki yazım hatasını düzelt",
      "PostgreSQL notundaki tarih hatasını düzelt",
      "Kurallar listesindeki madde numarasını düzelt",
    ]) {
      expect(assessEligibility({ ...base, request }).ok, request).toBe(true);
    }
  });
});

const diff = (over: Partial<DiffInput> = {}): DiffInput => ({
  numstat: [{ file: "docs/kullanim.md", added: 3, deleted: 2 }],
  outputFiles: 0,
  limitApprovals: 0,
  isSelf: true,
  ...over,
});
const diffReason = (v: ReturnType<typeof checkDiff>) => (v.ok ? "ok" : v.reason);

describe("hızlı yol › diff denetimi (2. kapı)", () => {
  it("tek dosyada birkaç satır uygundur", () => {
    expect(checkDiff(diff()).ok).toBe(true);
  });

  it("satır sınırı: 40 geçer, 41 çıkar", () => {
    const at = checkDiff(diff({ numstat: [{ file: "docs/a.md", added: 30, deleted: 10 }] }));
    expect(at.ok).toBe(true);
    const over = checkDiff(diff({ numstat: [{ file: "docs/a.md", added: 30, deleted: 11 }] }));
    expect(diffReason(over)).toBe("satir");
    expect(exitReasonText(over)).toBe(`satir: 41 > ${FAST_PATH_MAX_LINES}`);
  });

  it("çok dosyalı diff ret: dosya_sayisi", () => {
    const v = checkDiff(
      diff({
        numstat: [
          { file: "docs/a.md", added: 1, deleted: 0 },
          { file: "docs/b.md", added: 1, deleted: 0 },
        ],
      }),
    );
    expect(diffReason(v)).toBe("dosya_sayisi");
  });

  it("depo dosyası + teslim dosyası, iki teslim dosyası veya hiç değişiklik ret", () => {
    expect(diffReason(checkDiff(diff({ outputFiles: 1 })))).toBe("dosya_sayisi");
    expect(diffReason(checkDiff(diff({ numstat: [], outputFiles: 2 })))).toBe("dosya_sayisi");
    expect(diffReason(checkDiff(diff({ numstat: [], outputFiles: 0 })))).toBe("dosya_sayisi");
    expect(checkDiff(diff({ numstat: [], outputFiles: 1 })).ok).toBe(true);
  });

  it("korumalı dosya değiştiyse ret: korumali (satır az olsa bile)", () => {
    const v = checkDiff(
      diff({
        numstat: [{ file: "apps/coordinator/src/pipeline/deliver.ts", added: 1, deleted: 0 }],
      }),
    );
    expect(diffReason(v)).toBe("korumali");
    const multi = checkDiff(
      diff({
        numstat: [
          { file: "docs/a.md", added: 1, deleted: 0 },
          { file: "scripts/start.ps1", added: 1, deleted: 0 },
        ],
      }),
    );
    expect(diffReason(multi)).toBe("korumali");
  });

  it("başka projede .hafiza/ ve CLAUDE.md korumalı, protected.ts listesi uygulanmaz", () => {
    const other = { isSelf: false };
    expect(
      diffReason(
        checkDiff(
          diff({ ...other, numstat: [{ file: ".memory/notes.md", added: 1, deleted: 0 }] }),
        ),
      ),
    ).toBe("korumali");
    expect(
      checkDiff(diff({ ...other, numstat: [{ file: "scripts/a.ps1", added: 1, deleted: 0 }] })).ok,
    ).toBe(true);
  });

  it("paket manifesti değiştiyse ret: paket", () => {
    const v = checkDiff(
      diff({ isSelf: false, numstat: [{ file: "package-lock.json", added: 1, deleted: 1 }] }),
    );
    expect(diffReason(v)).toBe("paket");
  });

  it("ikili dosya veya geçersiz sayı ret: ikili", () => {
    expect(
      diffReason(
        checkDiff(diff({ numstat: [{ file: "docs/a.png", added: null, deleted: null }] })),
      ),
    ).toBe("ikili");
    expect(
      diffReason(checkDiff(diff({ numstat: [{ file: "docs/a.md", added: -1, deleted: 0 }] }))),
    ).toBe("ikili");
  });

  it("yürütmede sınır onayı istendiyse ret: dis_etki", () => {
    expect(diffReason(checkDiff(diff({ limitApprovals: 1 })))).toBe("dis_etki");
    expect(diffReason(checkDiff(diff({ limitApprovals: Number.NaN })))).toBe("dis_etki");
  });

  it("yeniden adlandırma (iki yol) belirsiz sayılır", () => {
    const v = checkDiff(diff({ numstat: [{ file: "docs/{a.md => b.md}", added: 0, deleted: 0 }] }));
    expect(diffReason(v)).toBe("dosya_sayisi");
  });

  it("çıkış nedeni metni yalnızca retle üretilir", () => {
    expect(exitReasonText(checkDiff(diff()))).toBeNull();
  });
});

describe("hızlı yol › belge ve kod ayrımı", () => {
  it("docs/** ve kök README.md belgedir", () => {
    expect(isDocsOnly(["docs/kullanim.md"])).toBe(true);
    expect(isDocsOnly(["docs/alt/not.md", "README.md"])).toBe(true);
    expect(isDocsOnly([])).toBe(true);
  });

  it("kod, istemler ve alt klasör README'leri belge sayılmaz", () => {
    expect(isDocsOnly(["apps/web/src/lib/strings.ts"])).toBe(false);
    expect(isDocsOnly(["packages/prompts/clarification.md"])).toBe(false);
    expect(isDocsOnly(["apps/web/README.md"])).toBe(false);
    expect(isDocsOnly(["docs/a.md", "apps/coordinator/src/index.ts"])).toBe(false);
    expect(isDocsOnly(["docs/../apps/x.ts"])).toBe(false);
    expect(isDocsOnly(["docs/"])).toBe(false);
  });
});
