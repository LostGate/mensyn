// Mensyn logosunun yollarını src/logo/paths.ts dosyasına yazar (m ayrı, noktalar ayrı: kapanışta tek tek gelirler).
// Kullanım: node scripts/gen-logo-paths.mjs <deliverables/mensyn-logo-v2/svg/acilis-koyu.svg> src/logo/paths.ts
import fs from "node:fs";
const [src, out] = process.argv.slice(2);
const svg = fs.readFileSync(src, "utf8");
const paths = [...svg.matchAll(/<path d="([^"]+)" fill="([^"]+)"/g)].map((m) => ({ d: m[1], fill: m[2] }));
// Açılış kartında ilk yol işaret, ikincisi yazı (renkten bağımsız).
const mark = paths[0].d;
const word = paths[1].d;
const subs = mark.split(/(?=M)/).map((s) => s.trim()).filter(Boolean);
const first = (s) => s.match(/M([\d.]+) ([\d.]+)/).slice(1).map(Number);
const m = subs.reduce((a, s) => (s.length > a.length ? s : a));
// Dots: center from the bbox of all numbers in the subpath.
const dots = subs.filter((s) => s !== m).map((s) => {
  const nums = s.match(/-?[\d.]+/g).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return { d: s, cx: +cx.toFixed(2), cy: +cy.toFixed(2), r: +((Math.max(...xs) - Math.min(...xs)) / 2).toFixed(2) };
}).sort((a, b) => a.cy - b.cy || a.cx - b.cx);
const body = `// Mensyn logosu (M3 açık halka, kil turuncusu #D97757). Biçim kaynağı: deliverables/mensyn-logo-v2/svg/acilis-koyu.svg
// (1920×1080 açılış kartı); yollar o kartın koordinatlarında. Üreten: scripts/gen-logo-paths.mjs.
export const LOGO_COLOR = "#D97757";
export const LOGO_INK = "#0E0E12";
export const LOGO_PAPER = "#F4F4F6";
/** Kilit (işaret + yazı) sınır kutusu, açılış kartı koordinatlarında. */
export const LOCKUP_BOX = { x: 620, y: 270, w: 680, h: 540 } as const;
/** m: omuz omuza iki ajan. */
export const MARK_M = ${JSON.stringify(m)};
/** Noktalar yukarıdan aşağı: koordinatör, iki ajan başı, dış ajanlar. */
export const MARK_DOTS: { d: string; cx: number; cy: number; r: number }[] = ${JSON.stringify(dots, null, 1)};
export const WORD = ${JSON.stringify(word)};
`;
fs.writeFileSync(out, body);
console.log(dots.map((d) => `${d.cx},${d.cy} r${d.r}`).join("\n"));
