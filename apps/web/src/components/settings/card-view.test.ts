// Çalışan kartı görünümü: Ayarlar'daki seçim cihazda saklanır, aynı ve öteki pencerelere anında
// ulaşır; ekip ızgarası seçime göre terminali kartta gösterir (uçtan uca bağlantı).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CARD_VIEWS,
  CARD_VIEW_KEY,
  DEFAULT_CARD_VIEW,
  isCardView,
  readCardView,
  selectCardView,
  showsTerminal,
  subscribeCardView,
} from "@/lib/card-view";
import { activeLanguage, setLanguage } from "@/lib/language";
import { settingsText } from "@/lib/strings-settings";
import { ThemeSection } from "./sections";

const SRC = resolve(__dirname, "../..");

describe("kart görünümü deposu", () => {
  let repo: Record<string, string>;
  let win: EventTarget;
  beforeEach(() => {
    repo = {};
    win = new EventTarget();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => repo[k] ?? null,
      setItem: (k: string, v: string) => (repo[k] = v),
    });
    vi.stubGlobal("window", win);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("varsayılan bugünkü ayrıntılı kart; bilinmeyen değer varsayılana düşer", () => {
    expect(DEFAULT_CARD_VIEW).toBe("ayrintili");
    expect(readCardView()).toBe("ayrintili");
    repo[CARD_VIEW_KEY] = "eski-bir-deger";
    expect(readCardView()).toBe("ayrintili");
    expect(isCardView("terminal")).toBe(true);
    expect(isCardView(undefined)).toBe(false);
  });

  it("seçim saklanır ve aynı penceredeki kartlara hemen bildirilir", () => {
    const changed = vi.fn();
    const stop = subscribeCardView(changed);
    selectCardView("terminal");
    expect(repo[CARD_VIEW_KEY]).toBe("terminal");
    expect(readCardView()).toBe("terminal");
    expect(changed).toHaveBeenCalledTimes(1);
    stop();
    selectCardView("karma");
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("öteki pencerenin değişikliği storage olayıyla gelir; başka anahtarlar yok sayılır", () => {
    const changed = vi.fn();
    subscribeCardView(changed);
    const storage = (key: string | null) => Object.assign(new Event("storage"), { key });
    win.dispatchEvent(storage("ws-tema"));
    expect(changed).not.toHaveBeenCalled();
    win.dispatchEvent(storage(CARD_VIEW_KEY));
    win.dispatchEvent(storage(null)); // localStorage.clear()
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("depolama kapalıyken (gizli pencere) çökmez, varsayılanı okur", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("kapalı");
      },
      setItem: () => {
        throw new Error("kapalı");
      },
    });
    expect(() => selectCardView("terminal")).not.toThrow();
    expect(readCardView()).toBe("ayrintili");
  });

  it("karma ve yalnız terminal kartta terminal gösterir", () => {
    expect(CARD_VIEWS.filter(showsTerminal)).toEqual(["karma", "terminal"]);
  });
});

describe("Ayarlar > Tema > Çalışan kartları", () => {
  const onceki = activeLanguage();
  afterEach(() => setLanguage(onceki));

  it("Tema bölümünde her seçenek önizlemesiyle; varsayılan seçili", () => {
    setLanguage("tr");
    const html = renderToStaticMarkup(createElement(ThemeSection));
    expect(html).toContain("data-card-view-chooser");
    for (const id of CARD_VIEWS) {
      expect(html).toContain(`data-card-view="${id}"`);
      expect(html).toContain(settingsText.theme.cardView.names[id]);
    }
    expect(html).toMatch(/aria-checked="true" data-card-view="ayrintili"/);
    expect(html).toContain("Yalnız terminal");
  });

  it("iki dilde ad ve açıklama var", () => {
    for (const dil of ["tr", "en"] as const) {
      setLanguage(dil);
      const t = settingsText.theme.cardView;
      expect(t.title && t.lead && t.default, dil).toBeTruthy();
      for (const id of CARD_VIEWS) expect(t.names[id] && t.hints[id], `${dil}:${id}`).toBeTruthy();
    }
  });
});

describe("ekip ızgarası seçime bağlı", () => {
  const source = readFileSync(resolve(SRC, "components/team/team-view.tsx"), "utf8");

  it("ızgara seçimi okur ve her karta geçirir", () => {
    expect(source).toMatch(/const view = useCardView\(\);/);
    expect(source).toMatch(/view=\{view\}/);
  });

  it("terminal görünümünde terminal kartta görünür, ayrıntılıda gizli ama bağlı kalır", () => {
    expect(source).toMatch(/const termView = !big && showsTerminal\(p\.view\);/);
    expect(source).toMatch(/hidden=\{!big && !termView\}/);
    // Gövde (yüz, adımlar) terminalin üstüne çizilmez.
    expect(source).toMatch(/!big && !termView && state === "calisiyor" && \(\s*<WorkerBody/);
    expect(source).toMatch(/\{calm && !termView && \(\s*<IdleBody/);
  });

  it("terminalli kartta tıklama terminale gider; büyütme başlıktan", () => {
    expect(source).toMatch(/role=\{big \? "dialog" : termView \? undefined : "button"\}/);
    expect(source).toMatch(/data-kart-buyut/);
    // 1/2/3 kısayolları terminale gider, kartın cevap düğmelerine değil.
    expect(source).toMatch(/useCardAnswer\(waiting && !termView \? pending : undefined\)/);
  });

  it("kartlardaki küçük terminaller yazımda solma/kayma canlandırması yapmaz (çoklu xterm yükü)", () => {
    const pane = readFileSync(resolve(SRC, "components/team/terminal-pane.tsx"), "utf8");
    expect(pane).toMatch(/if \(hiddenRef\.current \|\| !largeRef\.current\) return;/);
    expect(pane).toMatch(/largeRef\.current = large;/);
  });
});
