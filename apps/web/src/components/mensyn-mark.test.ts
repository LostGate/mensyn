import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MensynMark } from "./mensyn-mark";

// Sohbetteki Mensyn işareti (#184): boşta durağan, girişte/beklerken animasyon CSS'e bağlı; 16/24 px'te
// piksel ızgarası. Renk temaya göre (light-dark). Bağlantı koparsa işaret ya hiç oynamaz ya da azaltılmış harekette de oynar; burada sabitliyoruz.
const html = (p: Parameters<typeof MensynMark>[0]) =>
  renderToStaticMarkup(createElement(MensynMark, p));
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

describe("MensynMark", () => {
  it("boşta animasyon işareti taşımaz; ortada koordinatör, çevresinde altı çalışan", () => {
    const h = html({});
    expect(h).not.toContain("data-animate");
    expect(h).not.toContain("data-intro");
    expect(h.match(/class="mm-dot mm-merkez"/g)).toHaveLength(1);
    expect(h.match(/class="mm-dot mm-nokta"/g)).toHaveLength(6);
    // Eski Workspace işaretinin geometrisi (1024'lük ızgara): merkez r=108, nokta r=66, halka R=284.
    expect(h).toContain('cx="512" cy="512" r="108"');
    expect(h).toContain('cx="512" cy="228" r="66"');
  });

  it("çalışanlar süzülür: her nokta iki süzülme grubunda, süreleri birbirinden farklı; koordinatör sabit", () => {
    const h = html({});
    expect(h.match(/class="mm-suz-x"/g)).toHaveLength(6);
    expect(h.match(/class="mm-suz-y"/g)).toHaveLength(6);
    const durations = [...h.matchAll(/--tx:([\d.]+)s/g)].map((m) => m[1]);
    expect(new Set(durations).size).toBe(6);
  });

  it("beklerken ve girişte ilgili işaretleri taşır", () => {
    expect(html({ animate: true })).toContain('data-animate="true"');
    expect(html({ intro: true })).toContain('data-intro="true"');
  });

  it("16 ve 24 px'te piksel ızgarası, koordinatör + altı çalışan", () => {
    for (const px of [16, 24] as const) {
      const h = html({ px, animate: true });
      expect(h).toContain(`viewBox="0 0 ${px} ${px}"`);
      expect(h).toContain("data-px");
      expect(h.match(/class="mm-dot mm-nokta"/g)).toHaveLength(6);
      // Noktalar ızgaraya oturur: tüm koordinatlar tam sayı (merkez dairesinin sınırları da).
      for (const n of h.matchAll(/ (?:x|y|width|height|cx|cy|r)="([^"]+)"/g))
        expect(Number.isInteger(Number(n[1]))).toBe(true);
    }
  });

  it("CSS: dalga ve giriş tanımlı, azaltılmış harekette ikisi de durur", () => {
    for (const k of [
      "mensyn-dalga",
      "mensyn-dalga-px",
      "mensyn-belir",
      "mensyn-suz-x",
      "mensyn-suz-y",
      "mensyn-nefes",
    ])
      expect(css).toContain(`@keyframes ${k}`);
    const reduce = [
      ...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n  \}/g),
    ]
      .map((m) => m[1])
      .find((b) => b.includes(".mensyn-mark"));
    expect(reduce).toBeDefined();
    for (const sel of [".mm-suz-x", ".mm-suz-y", "[data-animate] .mm-dot", "[data-intro] .mm-dot"])
      expect(reduce).toContain(sel);
    expect(reduce).toContain("animation: none");
  });

  it("renkler temaya göre: koyuda krem + #da7250, açıkta mürekkep + #c35834", () => {
    expect(css).toContain("fill: light-dark(#c35834, #da7250)");
    expect(css).toContain("fill: light-dark(#141413, #f0efec)");
  });
});
