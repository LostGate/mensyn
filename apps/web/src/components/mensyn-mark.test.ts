import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MensynMark } from "./mensyn-mark";

// Sohbetteki Mensyn işareti (#184): boşta durağan, girişte/beklerken animasyon CSS'e bağlı; 16/24 px'te
// piksel ızgarası. Bağlantı koparsa işaret ya hiç oynamaz ya da azaltılmış harekette de oynar; burada sabitliyoruz.
const html = (p: Parameters<typeof MensynMark>[0]) =>
  renderToStaticMarkup(createElement(MensynMark, p));
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

describe("MensynMark", () => {
  it("boşta animasyon işareti taşımaz, yedi ajan noktası çizer", () => {
    const h = html({});
    expect(h).not.toContain("data-animate");
    expect(h).not.toContain("data-intro");
    expect(h.match(/class="mm-dot"/g)).toHaveLength(7);
  });

  it("ajanlar süzülür: her nokta iki süzülme grubunda, süreleri birbirinden farklı", () => {
    const h = html({});
    expect(h.match(/class="mm-suz-x"/g)).toHaveLength(7);
    expect(h.match(/class="mm-suz-y"/g)).toHaveLength(7);
    const durations = [...h.matchAll(/--tx:([\d.]+)s/g)].map((m) => m[1]);
    expect(new Set(durations).size).toBe(7);
    expect(h).not.toContain("D97757");
  });

  it("beklerken ve girişte ilgili işaretleri taşır", () => {
    expect(html({ animate: true })).toContain('data-animate="true"');
    expect(html({ intro: true })).toContain('data-intro="true"');
  });

  it("16 ve 24 px'te piksel ızgarası, beş ajan noktası", () => {
    for (const px of [16, 24] as const) {
      const h = html({ px, animate: true });
      expect(h).toContain(`viewBox="0 0 ${px} ${px}"`);
      expect(h).toContain('shape-rendering="crispEdges"');
      expect(h).toContain("data-px");
      expect(h.match(/class="mm-dot"/g)).toHaveLength(5);
      // Noktalar ızgaraya oturur: tüm koordinatlar tam sayı.
      for (const n of h.matchAll(/ (?:x|y|width|height)="([^"]+)"/g))
        expect(Number.isInteger(Number(n[1]))).toBe(true);
    }
  });

  it("CSS: dalga ve giriş tanımlı, azaltılmış harekette ikisi de durur", () => {
    for (const k of [
      "mensyn-dalga",
      "mensyn-dalga-px",
      "mensyn-ciz",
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
    for (const sel of [
      ".mm-suz-x",
      ".mm-suz-y",
      "[data-animate] .mm-dot",
      "[data-intro] .mm-dot",
      "[data-intro] .mm-govde",
    ])
      expect(reduce).toContain(sel);
    expect(reduce).toContain("animation: none");
  });
});
