/* global document, getComputedStyle, NodeFilter, SVGElement */
// Sayfada görünen her metnin rengini gerçek zeminine karşı ölçer (WCAG oranı).
// page.evaluate ile tarayıcıda çalışır; bu yüzden fonksiyon kendi içinde tamdır.
// Rol, metnin rengi hangi tema değişkenine eşitse odur: govde (--metin, eşik 7:1),
// ikincil (--metin2), not (--metin3), vurgu (--vurgu-metin) ve diger (eşik 4,5:1).
export function measureContrast() {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return { r, g, b, a };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const hex = ({ r, g, b }) =>
    "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const blend = (parent, sub) => ({
    r: parent.r * parent.a + sub.r * (1 - parent.a),
    g: parent.g * parent.a + sub.g * (1 - parent.a),
    b: parent.b * parent.a + sub.b * (1 - parent.a),
    a: 1,
  });
  const findBackground = (el) => {
    const layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n instanceof SVGElement && n.tagName !== "svg") {
        // SVG şekil zemini: metnin altında rect/path yoksa HTML atasına bakılır.
        continue;
      }
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0) {
        layers.push(c);
        if (c.a >= 1) break;
      }
    }
    let z = { r: 255, g: 255, b: 255, a: 1 };
    for (const k of layers.reverse()) z = blend(k, z);
    return z;
  };
  const root = getComputedStyle(document.documentElement);
  const tokenColor = {};
  const probe = document.createElement("span");
  document.body.appendChild(probe);
  for (const t of ["metin", "metin2", "metin3", "vurgu-metin"]) {
    probe.style.color = `var(--${t})`;
    tokenColor[getComputedStyle(probe).color] = t;
  }
  probe.remove();
  void root;
  const roleName = { metin: "govde", metin2: "ikincil", metin3: "not", "vurgu-metin": "vurgu" };
  const groups = {};
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none" || Number(st.opacity) === 0) continue;
    const colorStr = el instanceof SVGElement ? st.fill : st.color;
    const color = parse(colorStr);
    if (!color) continue;
    const ground = findBackground(el);
    const r = ratio(blend(color, ground), ground);
    const token = el instanceof SVGElement ? tokenColor[colorStr] : tokenColor[st.color];
    const role = roleName[token] ?? "diger";
    const g = (groups[role] ??= {
      rol: role,
      esik: role === "govde" ? 7 : 4.5,
      min: Infinity,
      adet: 0,
    });
    g.adet++;
    if (r < g.min) {
      g.min = r;
      g.renk = hex(color);
      g.zemin = hex(ground);
      g.ornek = `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : ""}: "${t.textContent.trim().slice(0, 24)}"`;
    }
  }
  return Object.values(groups).sort((a, b) => a.rol.localeCompare(b.rol));
}
