// İlk açılış kontrol listesi: temiz kurulum senaryosu adım adım, takılma süreleri, bayrak ve sinyal okuyucular.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  STUCK_AFTER_MS,
  checklistView,
  initialFlag,
  type ChecklistSignals,
} from "./setup-checklist";
import { coordinatorPhase, isSignedIn, trustSignals } from "./setup-checklist-server";
import { checklistText } from "./strings-checklist";
import { activeLanguage, setLanguage } from "./language";

const fresh: ChecklistSignals = {
  signedIn: false,
  trusted: false,
  coordinator: "starting",
  workers: { total: 10, open: 0 },
};
const states = (s: ChecklistSignals, w = {}) =>
  checklistView(s, w).items.map((i) => `${i.id}:${i.state}`);

describe("temiz kurulum senaryosu", () => {
  it("giriş yok: giriş takıldı (Girişi aç), güven girişten sonra bekler", () => {
    const v = checklistView(fresh);
    expect(states(fresh)).toEqual([
      "claude:stuck",
      "trust:waiting",
      "coordinator:waiting",
      "workers:waiting",
    ]);
    expect(v.focus).toMatchObject({ id: "claude", stuck: "signin", action: "signin" });
    expect(v.items[1]!.wait).toBe("afterSignin");
    expect(v.items[3]).toMatchObject({ wait: "afterCoordinator", count: { ready: 0, total: 10 } });
    expect(v.readyCount).toBe(0);
  });

  it("giriş yapıldı, güven yok: güven takıldı ve aynı pencereyi açar", () => {
    const s = { ...fresh, signedIn: true };
    expect(checklistView(s).focus).toMatchObject({ id: "trust", stuck: "trust", action: "signin" });
  });

  it("güven yokken açık terminaller hazır sayılmaz (güven sorusunda dururlar)", () => {
    const s: ChecklistSignals = {
      signedIn: true,
      trusted: false,
      coordinator: "up",
      workers: { total: 10, open: 10 },
    };
    const w = checklistView(s).items[3]!;
    expect(w).toMatchObject({ state: "waiting", count: { ready: 0, total: 10 } });
  });

  it("koordinatör hazır, terminaller açılıyor: n/10 sayılır", () => {
    const s: ChecklistSignals = {
      signedIn: true,
      trusted: true,
      coordinator: "up",
      workers: { total: 10, open: 4 },
    };
    const v = checklistView(s);
    expect(v.items[3]).toMatchObject({
      state: "waiting",
      wait: "opening",
      count: { ready: 4, total: 10 },
    });
    expect(v.readyCount).toBe(3);
    expect(v.focus).toBeNull();
  });

  it("hepsi hazır: kapanır", () => {
    const s: ChecklistSignals = {
      signedIn: true,
      trusted: true,
      coordinator: "up",
      workers: { total: 10, open: 10 },
    };
    const v = checklistView(s);
    expect(v.allReady).toBe(true);
    expect(v.readyCount).toBe(4);
  });
});

describe("takılma", () => {
  const ready = { signedIn: true, trusted: true };

  it("koordinatör kapalıysa hemen takıldı (Yeniden başlat)", () => {
    const v = checklistView({ ...fresh, ...ready, coordinator: "down" });
    expect(v.focus).toMatchObject({ id: "coordinator", stuck: "coordinatorDown", action: "start" });
  });

  it("koordinatör uzun süre başlamıyorsa takıldı", () => {
    const s = { ...fresh, ...ready };
    expect(checklistView(s, { coordinator: STUCK_AFTER_MS.coordinator - 1 }).focus).toBeNull();
    expect(checklistView(s, { coordinator: STUCK_AFTER_MS.coordinator }).focus).toMatchObject({
      stuck: "coordinatorSlow",
      action: "start",
    });
  });

  it("terminaller uzun süre açılmıyorsa takıldı (Yeniden dene); koordinatör beklenirken sayılmaz", () => {
    const s: ChecklistSignals = { ...ready, coordinator: "up", workers: { total: 3, open: 1 } };
    expect(checklistView(s, { workers: STUCK_AFTER_MS.workers }).focus).toMatchObject({
      id: "workers",
      stuck: "workersSlow",
      action: "retry",
    });
    const waiting = { ...s, coordinator: "starting" as const };
    expect(checklistView(waiting, { workers: STUCK_AFTER_MS.workers }).items[3]!.state).toBe(
      "waiting",
    );
  });

  it("birden çok takılmada sıradaki ilk madde odakta", () => {
    const v = checklistView({ ...fresh, coordinator: "down" });
    expect(v.focus?.id).toBe("claude");
  });
});

describe("güven durumları", () => {
  const base: ChecklistSignals = { ...fresh, signedIn: true };

  it("ayar dosyası bozuksa girişten bağımsız takıldı", () => {
    for (const signedIn of [true, false]) {
      const item = checklistView({ ...base, signedIn, trustReadable: false }).items[1]!;
      expect(item).toMatchObject({ state: "stuck", stuck: "trustBroken", action: "signin" });
    }
  });

  it("kurulumda onay verildiyse önce bekler, uzarsa takıldı", () => {
    const s = { ...base, trustConsent: true };
    expect(checklistView(s).items[1]).toMatchObject({ state: "waiting", wait: "granting" });
    expect(checklistView(s, { trust: STUCK_AFTER_MS.trust }).items[1]).toMatchObject({
      state: "stuck",
      stuck: "trust",
    });
  });
});

describe("bayrak", () => {
  it("yeni kurulum açık, süregelen kurulum kapalı başlar", () => {
    expect(initialFlag(false, false)).toBe("active");
    expect(initialFlag(true, false)).toBe("active");
    expect(initialFlag(false, true)).toBe("active");
    expect(initialFlag(true, true)).toBe("done");
  });
});

describe("sinyal okuyucular", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "kurulum-listesi-"));

  it("giriş: .claude/.credentials.json varsa", () => {
    const home = dir();
    expect(isSignedIn(home)).toBe(false);
    mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".claude", ".credentials.json"), "{}");
    expect(isSignedIn(home)).toBe(true);
  });

  it("güven: claude-trust üzerinden (üst klasör sayılır, bozuk dosya okunamaz, onay .env'den)", () => {
    const file = join(dir(), ".claude.json");
    writeFileSync(
      file,
      JSON.stringify({ projects: { "C:/Mensyn": { hasTrustDialogAccepted: true } } }),
    );
    expect(trustSignals("C:/Mensyn", { configFile: file, env: {} })).toEqual({
      trusted: true,
      trustReadable: true,
      trustConsent: false,
    });
    expect(trustSignals("C:/Mensyn/alt", { configFile: file, env: {} }).trusted).toBe(true);
    expect(
      trustSignals("D:/x", { configFile: file, env: { WORKSPACE_CLAUDE_TRUST: "1" } }),
    ).toEqual({
      trusted: false,
      trustReadable: true,
      trustConsent: true,
    });
    const broken = join(dir(), ".claude.json");
    writeFileSync(broken, "{ bozuk");
    expect(trustSignals("C:/Mensyn", { configFile: broken, env: {} }).trustReadable).toBe(false);
    expect(trustSignals(null).trusted).toBe(false);
  });

  it("koordinatör: taze atış hazır, hiç atış başlıyor, eski atış açılışta başlıyor sonra kapalı", () => {
    const now = Date.parse("2026-12-09T10:00:00Z");
    expect(coordinatorPhase(new Date(now - 5_000).toISOString(), now, 999_999)).toBe("up");
    expect(coordinatorPhase(null, now, 999_999)).toBe("starting");
    const old = new Date(now - 60_000).toISOString();
    expect(coordinatorPhase(old, now, 10_000)).toBe("starting");
    expect(coordinatorPhase(old, now, 999_999)).toBe("down");
  });
});

describe("metinler", () => {
  const previous = activeLanguage();
  afterEach(() => setLanguage(previous));

  it("her takılmanın çözüm cümlesi ve düğmesi iki dilde var", () => {
    for (const lang of ["en", "tr"] as const) {
      setLanguage(lang);
      for (const k of [
        "signin",
        "trust",
        "trustBroken",
        "coordinatorDown",
        "coordinatorSlow",
        "workersSlow",
      ] as const)
        expect(checklistText.fix[k].length).toBeGreaterThan(10);
      for (const k of ["signin", "start", "retry"] as const)
        expect(checklistText.action[k].length).toBeGreaterThan(2);
    }
  });
});
