// Ajan yüzü çizim motoru (canvas 2D, React'ten bağımsız). Bütün nitelikler yaylarla hedefe akar:
// hâl değişince gözler bir biçimden ötekine süzülür, renk yumuşakça döner, gövde ezilip esner.
// Kendi tasarımımız: içten ışıyan şişkin yastık gövde (süperelips, yüzey altı saçılımı), yakın iki dik göz (parlak noktalı), alında
// durum ışığı, durum renginde hale ve yer gölgesi. Başın sol üstünde durum rozeti (renkli daire +
// koyu simge), her işe kendi göz davranışı, kısık göz, kıvılcımlar ve "yenileniyor" tarama ışığı.
// Simge döngüleri tek ritimden (VURUS).
import { subscribeToFrame } from "./frame-clock";
import { AILE, LOOP, STATUS, BEAT, type FaceStatus } from "./face-state";

export type Rgb = [number, number, number];

interface Target {
  ton: number; // gövdeye karışan durum rengi
  halo: number; // çevredeki ışıma
  wide: number; // iri göz
  happy: number;
  plain: number;
  kapali: number;
  squint: number; // odaklı kısık göz
  kivilcim: number; // başın üstünde kıvılcımlar
  /** Rozet simgesi; yoksa rozet görünmez. */
  simge: Icon | null;
}

export type Icon =
  | "nokta3"
  | "sayfa"
  | "buyutec"
  | "imlec"
  | "komut"
  | "tik"
  | "sayfalar"
  | "halka"
  | "yildiz"
  | "ucak"
  | "yorunge"
  | "kumsaati"
  | "unlem"
  | "soru"
  | "carpi"
  | "yenile";

const H = (icon: Icon | null, o: Partial<Omit<Target, "simge">> = {}): Target => ({
  ton: 0.18,
  halo: 0.45,
  wide: 0,
  happy: 0,
  plain: 0,
  kapali: 0,
  squint: 0,
  kivilcim: 0,
  simge: icon,
  ...o,
});

const TARGET: Record<FaceStatus, Target> = {
  bosta: H(null, { ton: 0, halo: 0.12 }),
  dusunuyor: H("nokta3", { ton: 0.17 }),
  okuyor: H("sayfa", { ton: 0.16 }),
  web: H("buyutec", { wide: 0.35 }),
  duzenliyor: H("imlec", { ton: 0.2, halo: 0.5 }),
  komut: H("komut", { ton: 0.2, halo: 0.5, squint: 0.3 }),
  test: H("tik", { ton: 0.2, halo: 0.5 }),
  belge: H("sayfalar", { ton: 0.2, halo: 0.5 }),
  render: H("halka", { squint: 0.5 }),
  gorsel: H("yildiz", { wide: 0.5, kivilcim: 1 }),
  mesaj: H("ucak", { ton: 0.2, halo: 0.5 }),
  yardimci: H("yorunge", { ton: 0.16, halo: 0.4 }),
  waiting: H("kumsaati", { ton: 0.1, halo: 0.3, squint: 0.25 }),
  onay: H("unlem", { ton: 0.24, halo: 0.6, wide: 1 }),
  cevap: H("soru", { ton: 0.24, halo: 0.6, wide: 1 }),
  hata: H("carpi", { ton: 0.22, halo: 0.5, plain: 1 }),
  yenileniyor: H("yenile", { ton: 0.08, halo: 0.3, kapali: 1 }),
  bitti: H("tik", { happy: 1, halo: 0.55, kivilcim: 1 }),
  uyku: H(null, { ton: 0, halo: 0, kapali: 1 }),
};

/** Hâlin rozet simgesi (yoksa rozet görünmez); 3B motor da aynı tabloyu kullanır. */
export const statusIcon = (d: FaceStatus): Icon | null => TARGET[d].simge;

const hex = (h: string): Rgb => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
export const colorOf = (d: FaceStatus): Rgb => {
  // Boşta gövdeye yakın sıcak gri, uykuda sönük gri; diğerleri ailenin palet rengi.
  if (d === "bosta") return [185, 181, 171];
  if (d === "uyku") return [141, 138, 131];
  return hex(AILE[STATUS[d].aile].hex);
};

// Gövdenin ışıklı, orta ve gölgeli tonları (durum rengi bunlara karışır).
const TOP: Rgb = [255, 254, 252];
const MIDDLE: Rgb = [240, 236, 230];
const BOTTOM: Rgb = [200, 192, 182];
const EYE = "#2a2724";
const ICON_COLOR = "#1b1a19";

/** Sönümlü yay: hızla hedefe gider, hafif taşar, durulur. */
export class Spring {
  v = 0;
  constructor(
    public x: number,
    private k = 170,
    private d = 18,
  ) {}
  step(target: number, dt: number) {
    this.v += ((target - this.x) * this.k - this.v * this.d) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const rgb = (c: Rgb, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
/** Güçlü ease-out (globals.css --ease-out ile aynı aile), 0..1. */
const exit = (u: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
const easeInOut = (u: number) => {
  const x = Math.min(1, Math.max(0, u));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const envelope = (t: number, p: number) => (((t % p) + p) % p) / p;

/**
 * Rozet simgesi: birim daire içinde (yarıçap 1), koyu çizgi. t ortak saat; `kalin` küçük kartta
 * çizgileri kalınlaştırır.
 */
export function drawIcon(g: CanvasRenderingContext2D, s: Icon, t: number, bold = 1) {
  g.strokeStyle = ICON_COLOR;
  g.fillStyle = ICON_COLOR;
  g.lineWidth = 0.17 * bold;
  g.lineCap = "round";
  g.lineJoin = "round";
  const path = (pts: [number, number][]) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  switch (s) {
    case "nokta3": {
      for (let i = 0; i < 3; i++) {
        const p = 0.5 + 0.5 * Math.sin(((t - i * BEAT * 0.25) / BEAT) * Math.PI);
        g.globalAlpha = 0.35 + 0.65 * p;
        g.beginPath();
        g.arc((i - 1) * 0.42, -p * 0.08, 0.13, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      break;
    }
    case "sayfa": {
      // Sayfa ve üç satır; okunan satır koyu, diğerleri soluk. Satır başına bir vuruş.
      g.lineWidth = 0.14 * bold;
      g.beginPath();
      g.roundRect(-0.4, -0.52, 0.8, 1.04, 0.12);
      g.stroke();
      const line = Math.floor(t / BEAT) % 3;
      const u = envelope(t, BEAT);
      for (let i = 0; i < 3; i++) {
        const y = -0.22 + i * 0.22;
        g.globalAlpha = i === line ? 1 : 0.3;
        const w = i === line ? 0.44 * Math.min(1, u * 1.25) : 0.44;
        path([
          [-0.22, y],
          [-0.22 + Math.max(0.02, w), y],
        ]);
      }
      g.globalAlpha = 1;
      break;
    }
    case "buyutec": {
      const a = envelope(t, LOOP) * Math.PI * 2;
      const ox = Math.cos(a) * 0.12;
      const vote = Math.sin(a) * 0.12;
      g.beginPath();
      g.arc(ox - 0.1, vote - 0.1, 0.32, 0, Math.PI * 2);
      g.stroke();
      path([
        [ox + 0.13, vote + 0.13],
        [ox + 0.4, vote + 0.4],
      ]);
      break;
    }
    case "imlec": {
      // Üst satır sabit; alt satır iki vuruşta uzar, imleç vuruş başına yanıp söner.
      g.globalAlpha = 0.4;
      path([
        [-0.42, -0.2],
        [0.36, -0.2],
      ]);
      g.globalAlpha = 1;
      const u = easeInOut(envelope(t, BEAT * 2) * 1.15);
      const x = -0.42 + 0.62 * u;
      path([
        [-0.42, 0.2],
        [Math.max(-0.4, x), 0.2],
      ]);
      g.globalAlpha = envelope(t, BEAT) < 0.55 ? 1 : 0.15;
      g.lineWidth = 0.12 * bold;
      path([
        [x + 0.14, 0.02],
        [x + 0.14, 0.38],
      ]);
      g.globalAlpha = 1;
      break;
    }
    case "komut": {
      path([
        [-0.42, -0.24],
        [-0.14, 0],
        [-0.42, 0.24],
      ]);
      g.globalAlpha = envelope(t, BEAT) < 0.55 ? 1 : 0.15;
      path([
        [0.02, 0.26],
        [0.4, 0.26],
      ]);
      g.globalAlpha = 1;
      break;
    }
    case "tik": {
      // Çizilir (yarım vuruş), bekler, solar; döngü iki vuruş.
      const u = envelope(t, BEAT * 2);
      const draw = exit(u / 0.3);
      const sol = u > 0.8 ? 1 - (u - 0.8) / 0.2 : 1;
      const pts: [number, number][] = [
        [-0.38, 0.02],
        [-0.12, 0.28],
        [0.4, -0.26],
      ];
      const l1 = Math.hypot(0.26, 0.26);
      const l2 = Math.hypot(0.52, 0.54);
      const L = (l1 + l2) * draw;
      g.globalAlpha = sol;
      g.beginPath();
      g.moveTo(...pts[0]);
      if (L <= l1) {
        const k = L / l1;
        g.lineTo(pts[0][0] + 0.26 * k, pts[0][1] + 0.26 * k);
      } else {
        const k = (L - l1) / l2;
        g.lineTo(...pts[1]);
        g.lineTo(pts[1][0] + 0.52 * k, pts[1][1] - 0.54 * k);
      }
      g.stroke();
      g.globalAlpha = 1;
      break;
    }
    case "sayfalar": {
      // Arkada dizilmiş sayfa; öndeki sayfa alttan gelip yerine oturur (tam döngü).
      g.lineWidth = 0.13 * bold;
      g.globalAlpha = 0.35;
      g.beginPath();
      g.roundRect(-0.26, -0.56, 0.68, 0.86, 0.1);
      g.stroke();
      const u = envelope(t, LOOP);
      const enter = exit(u / 0.35);
      const sol = u > 0.85 ? 1 - (u - 0.85) / 0.15 : 1;
      g.globalAlpha = enter * sol;
      const dy = (1 - enter) * 0.35;
      g.beginPath();
      g.moveTo(-0.42, -0.4 + dy);
      g.lineTo(0.06, -0.4 + dy);
      g.lineTo(0.26, -0.2 + dy);
      g.lineTo(0.26, 0.5 + dy);
      g.lineTo(-0.42, 0.5 + dy);
      g.closePath();
      g.stroke();
      g.lineWidth = 0.1 * bold;
      path([
        [-0.24, 0.06 + dy],
        [0.08, 0.06 + dy],
      ]);
      path([
        [-0.24, 0.26 + dy],
        [0.02, 0.26 + dy],
      ]);
      g.globalAlpha = 1;
      break;
    }
    case "halka": {
      // Sabit hızla (doğrusal) dolan ilerleme halkası.
      g.lineWidth = 0.15 * bold;
      g.globalAlpha = 0.25;
      g.beginPath();
      g.arc(0, 0, 0.42, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
      const u = envelope(t, LOOP * 1.5);
      g.beginPath();
      g.arc(0, 0, 0.42, -Math.PI / 2, -Math.PI / 2 + Math.max(0.05, u) * Math.PI * 2);
      g.stroke();
      break;
    }
    case "yildiz": {
      const p = 0.5 + 0.5 * Math.sin((t / LOOP) * Math.PI * 2);
      const s = 0.82 + 0.18 * p;
      g.save();
      g.rotate((p - 0.5) * 0.25);
      g.scale(s, s);
      g.beginPath();
      const r1 = 0.5;
      const r2 = 0.14;
      for (let i = 0; i < 8; i++) {
        const r = i % 2 ? r2 : r1;
        const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
        if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        else g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
      g.restore();
      break;
    }
    case "ucak": {
      // Uçak sağ üste uçup solar, aynı anda sol alttan yenisi gelir (üç vuruş).
      const u = envelope(t, BEAT * 3);
      const plane = (x: number, y: number, a: number) => {
        g.globalAlpha = a;
        g.save();
        g.translate(x, y);
        g.rotate(-Math.PI / 4);
        g.beginPath();
        g.moveTo(0.42, 0);
        g.lineTo(-0.36, -0.3);
        g.lineTo(-0.2, 0);
        g.lineTo(-0.36, 0.3);
        g.closePath();
        g.fill();
        g.restore();
      };
      if (u < 0.6) plane(0, 0, 1);
      else {
        const k = easeInOut((u - 0.6) / 0.4);
        plane(k * 0.7, -k * 0.7, 1 - k);
        plane(-0.5 + k * 0.5, 0.5 - k * 0.5, k);
      }
      g.globalAlpha = 1;
      break;
    }
    case "yorunge": {
      g.globalAlpha = 0.25;
      g.lineWidth = 0.1 * bold;
      g.beginPath();
      g.arc(0, 0, 0.34, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
      const a = envelope(t, BEAT * 3) * Math.PI * 2;
      for (const k of [0, Math.PI]) {
        g.beginPath();
        g.arc(Math.cos(a + k) * 0.34, Math.sin(a + k) * 0.34, 0.14, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case "kumsaati": {
      // Kum saati: üst hazne iki döngüde boşalır, alttaki dolar; dolunca yumuşakça başa döner.
      const u = envelope(t, LOOP * 2);
      const sand = easeInOut(Math.min(1, u / 0.9));
      const fade = u > 0.9 ? 1 - (u - 0.9) / 0.1 : 1;
      path([
        [-0.3, -0.42],
        [0.3, -0.42],
        [0.04, 0],
        [0.3, 0.42],
        [-0.3, 0.42],
        [-0.04, 0],
        [-0.3, -0.42],
      ]);
      g.globalAlpha = fade;
      // Üst kum: tepesi aşağı iner (üçgen küçülür).
      const top = 0.3 * (1 - sand);
      if (top > 0.02) {
        g.beginPath();
        g.moveTo(-top, -0.06 - top * 1.1);
        g.lineTo(top, -0.06 - top * 1.1);
        g.lineTo(0, -0.04);
        g.closePath();
        g.fill();
      }
      // Alt kum: tabandan yükselir.
      const low = 0.3 * sand;
      if (low > 0.02) {
        g.beginPath();
        g.moveTo(-0.26, 0.38);
        g.lineTo(0.26, 0.38);
        g.lineTo(0, 0.38 - low * 1.1);
        g.closePath();
        g.fill();
      }
      g.globalAlpha = 1;
      break;
    }
    case "unlem": {
      path([
        [0, -0.42],
        [0, 0.1],
      ]);
      g.beginPath();
      g.arc(0, 0.36, 0.1, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case "soru": {
      // Soru işareti: üstte kanca, altında nokta (onaydaki ünlemle aynı ağırlık).
      g.beginPath();
      g.arc(0, -0.2, 0.22, Math.PI * 1.05, Math.PI * 2.3);
      g.lineTo(0, 0.1);
      g.stroke();
      g.beginPath();
      g.arc(0, 0.36, 0.1, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case "carpi": {
      path([
        [-0.3, -0.3],
        [0.3, 0.3],
      ]);
      path([
        [0.3, -0.3],
        [-0.3, 0.3],
      ]);
      break;
    }
    case "yenile": {
      // Dönen yay ok: iki vuruşta tam tur (doğrusal).
      g.save();
      g.rotate(envelope(t, BEAT * 2) * Math.PI * 2);
      g.lineWidth = 0.15 * bold;
      g.beginPath();
      g.arc(0, 0, 0.38, -Math.PI * 0.1, Math.PI * 1.45);
      g.stroke();
      const a = Math.PI * 1.45;
      const ux = Math.cos(a) * 0.38;
      const uy = Math.sin(a) * 0.38;
      g.beginPath();
      g.moveTo(ux + 0.2, uy - 0.04);
      g.lineTo(ux, uy);
      g.lineTo(ux + 0.02, uy + 0.22);
      g.stroke();
      g.restore();
      break;
    }
  }
}

export interface FaceEngine {
  durum(d: FaceStatus): void;
  /** Görünmezken (perde, büyütülmüş kart, ekran dışı) döngüyü bekletir; açılınca kaldığı yerden sürer. */
  wait(b: boolean): void;
  stop(): void;
}

/** Rozetin ayırma halkası kart zemininin rengindedir (--terminal-bg; temaya göre değişir). */
const readGround = (el: Element) =>
  getComputedStyle(el).getPropertyValue("--terminal-bg").trim() || "#1b1a19";
/** Açık tema: <html data-tema="koyu"> yoksa (globals.css). */
const themeOpen = () => document.documentElement.dataset.tema !== "koyu";

export function startFace(canvas: HTMLCanvasElement, first: FaceStatus, seed: number): FaceEngine {
  const g = canvas.getContext("2d");
  if (!g) return { durum() {}, wait() {}, stop() {} };
  let ground = readGround(canvas);
  let openTheme = themeOpen();
  const watchTheme = new MutationObserver(() => {
    ground = readGround(canvas);
    openTheme = themeOpen();
    if (reducedMotion) draw();
  });
  watchTheme.observe(document.documentElement, { attributes: true });
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  const themeChanged = () => {
    ground = readGround(canvas);
    openTheme = themeOpen();
    if (reducedMotion) draw();
  };
  systemTheme.addEventListener("change", themeChanged);
  let status = first;
  let random = (seed * 9301 + 49297) % 233280;
  const rnd = () => (random = (random * 9301 + 49297) % 233280) / 233280;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const h0 = TARGET[first];
  let color: Rgb = colorOf(first);
  let badgeColor: Rgb = colorOf(first);
  const tone = new Spring(h0.ton, 60, 15);
  const halo = new Spring(h0.halo, 60, 15);
  const wide = new Spring(h0.wide);
  const happy = new Spring(h0.happy);
  const plain = new Spring(h0.plain);
  const closed = new Spring(h0.kapali, 120, 17);
  const squint = new Spring(h0.squint);
  const spark = new Spring(h0.kivilcim, 90, 16);
  const badge = new Spring(h0.simge ? 1 : 0); // rozet görünürlüğü (ölçek 0,6→1 + saydamlık)
  const badgeHit = new Spring(0, 300, 14); // simge değişince kısa büyüme
  const lookX = new Spring(0, 110, 15);
  const lookY = new Spring(0, 110, 15);
  const sx = new Spring(1, 320, 13);
  const sy = new Spring(1, 320, 13);
  const jump = new Spring(0, 260, 16);
  const slope = new Spring(0, 90, 12);
  const tremble = new Spring(0, 600, 9);
  const scan = new Spring(h0.simge === "yenile" ? 1 : 0, 90, 16);
  // Kartın üzerine gelince yüz %3 büyür; CSS transform tuvali yeniden örnekleyip bulandırdığı için
  // büyütme çizimin içinde yapılır.
  const enlarge = new Spring(1, 300, 26);
  let above = false;

  let icon: Icon | null = h0.simge;
  let oldIcon: Icon | null = null;
  let iconT = -1; // simge geçişinin başladığı an
  let statusT = 0; // son hâl değişiminin anı

  let open = 1;
  let blinkStart = -1;
  let nextBlink = 1 + rnd() * 3;
  let doubleBlink = false;
  let lookTarget = [0, 0];
  let nextLook = 2 + rnd() * 3;
  let nextJump = 0.6;
  let lastPlane = 0;
  let lastPage = 0;
  let t = rnd() * 4; // kartlar aynı karede başlamasın
  let previous = performance.now();
  // Döngü ortak kare saatinde (frame-clock.ts): ~60 kare/sn, kart göstergeleriyle aynı karede.
  let release: (() => void) | null = null;
  let waiting = false;

  const beat = (ezX: number, ezY: number) => {
    sx.v += ezX;
    sy.v += ezY;
  };

  // Tuvalin ekrandaki gerçek piksel boyutu. Kutu çoğu zaman kesirli CSS boyutunda (kart yüksekliğinin
  // %54'ü); tampon clientWidth × DPR'den hesaplanınca birkaç kesir piksel sapıyor ve tarayıcı tuvali
  // yeniden örnekleyip kenarları tırtıklı gösteriyordu. devicePixelContentBoxSize birebir eşleşir;
  // ekran ya da yakınlaştırma değişince de yeniden bildirilir.
  let pikselW = 0;
  let pikselH = 0;
  const readMeasure = () => {
    const r = canvas.getBoundingClientRect();
    const d = window.devicePixelRatio || 1;
    pikselW = Math.round(r.width * d);
    pikselH = Math.round(r.height * d);
  };

  const draw = () => {
    if (!pikselW) readMeasure();
    const W = Math.max(1, pikselW);
    const Hh = Math.max(1, pikselH);
    if (canvas.width !== W || canvas.height !== Hh) {
      canvas.width = W;
      canvas.height = Hh;
    }
    g.clearRect(0, 0, W, Hh);
    g.save();
    g.translate(W / 2, Hh / 2);
    g.scale(enlarge.x, enlarge.x);
    g.translate(-W / 2, -Hh / 2);
    const S = Math.min(W, Hh);
    const R = S * 0.3;
    const cx = W / 2;
    const groundY = Hh / 2 + R * 0.95;
    const hy = -jump.x * R;
    // Yastık gövde enine biraz geniş (coucou oranı ~1,3:1).
    const bw = R * 1.06 * sx.x;
    const bh = R * 0.82 * sy.x;
    const by = groundY - bh + hy;

    // Tema: kart iki temada da koyu, ama açık temada zemin daha sıcak ve açık (#1b1a19 / #141414).
    // Açık temada ışıma ve temas gölgesi biraz güçlenir ki zeminden ayrım aynı kalsın.
    const haloPower = openTheme ? 1.18 : 1;
    const shadowPower = openTheme ? 1.15 : 1;

    // Arkada durum renginde ışıma: yakında yoğun, uzakta geniş sis; tuval kenarına varmadan söner.
    if (halo.x > 0.01) {
      const hr = Math.min(W / 2, Hh / 2) * 0.98;
      const hg = g.createRadialGradient(cx, by + bh * 0.1, R * 0.2, cx, by + bh * 0.1, hr);
      hg.addColorStop(0, rgb(color, 0.55 * halo.x * haloPower));
      hg.addColorStop(0.35, rgb(color, 0.3 * halo.x * haloPower));
      hg.addColorStop(0.7, rgb(color, 0.12 * halo.x * haloPower));
      hg.addColorStop(1, rgb(color, 0));
      g.fillStyle = hg;
      g.fillRect(0, 0, W, Hh);
    }

    // Yer: geniş yumuşak gölge + gövdenin hemen altında koyu temas gölgesi; zıplarken açılır, solar.
    const load = Math.max(0, jump.x);
    g.save();
    g.translate(cx, groundY + R * 0.05);
    g.scale(1, 0.2);
    const gg = g.createRadialGradient(0, 0, 0, 0, 0, R * (1.2 - load * 0.4));
    gg.addColorStop(0, `rgba(0,0,0,${(0.4 - load * 0.22) * shadowPower})`);
    gg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gg;
    g.beginPath();
    g.arc(0, 0, R * 1.35, 0, Math.PI * 2);
    g.fill();
    const tg = g.createRadialGradient(0, 0, 0, 0, 0, R * (0.78 - load * 0.3));
    tg.addColorStop(0, `rgba(0,0,0,${Math.max(0, 0.7 - load * 1.1) * shadowPower})`);
    tg.addColorStop(0.6, `rgba(0,0,0,${Math.max(0, 0.3 - load * 0.5) * shadowPower})`);
    tg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = tg;
    g.beginPath();
    g.arc(0, 0, R * 0.85, 0, Math.PI * 2);
    g.fill();
    g.restore();

    g.save();
    g.translate(cx + tremble.x * R, by);
    g.rotate(slope.x);

    // Gövde: şişkin yastık (süperelips; üst ve yanlar dışa şişkin, alt daha düz oturuyor), ışık sol
    // üstten. Katmanlar: silüetten taşan durum rengi ışıması, hacim, alt yarıda yüzey altı saçılımı
    // (durum rengi gövdenin içinden yanıyor), içten ışıma, altta kapanma, kenarda bulanık renkli
    // bant, alt kenarda yansıyan ışık, tepede parlama. Yenilenirken hafif söner.
    const last = scan.x * 0.12;
    const body = new Path2D();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const n = s > 0 ? 3.1 : 2.45;
      const px = bw * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
      const py = bh * Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
      if (i === 0) body.moveTo(px, py);
      else body.lineTo(px, py);
    }
    body.closePath();
    // Durum rengi gövdede daha görünür olsun diye ton büyütülür (hâl tablosu aynı kalır).
    const tint = Math.min(1, tone.x * 2.6);
    const dim = (c: Rgb, k = 1) => blend(c, [130, 128, 122], last * k);
    const openColor = dim(blend(TOP, color, 0.06 + tint * 0.22));
    const middle = dim(blend(MIDDLE, color, 0.16 + tint * 0.42));
    const dark = dim(blend(BOTTOM, color, 0.34 + tint * 0.55), 0.8);
    const brightColor = blend(color, [255, 255, 255], 0.22);

    // Silüetten taşan ışıma: gövde kendi renginde parlıyor.
    g.shadowColor = rgb(blend(color, [255, 255, 255], 0.25), (0.1 + halo.x * 0.75) * haloPower);
    g.shadowBlur = R * (0.35 + halo.x * 0.35);
    g.fillStyle = rgb(middle);
    g.fill(body);
    g.shadowColor = "transparent";

    const volume = g.createRadialGradient(
      -bw * 0.3,
      -bh * 0.55,
      0,
      -bw * 0.05,
      -bh * 0.05,
      bw * 1.5,
    );
    volume.addColorStop(0, rgb(openColor));
    volume.addColorStop(0.42, rgb(middle));
    volume.addColorStop(1, rgb(dark));
    g.fillStyle = volume;
    g.fill(body);
    g.save();
    g.clip(body);
    // Yüzey altı saçılımı: alt yarı durum renginde içten yanar.
    const sss = g.createLinearGradient(0, -bh * 0.1, 0, bh);
    sss.addColorStop(0, rgb(brightColor, 0));
    sss.addColorStop(0.55, rgb(brightColor, 0.14 + tint * 0.3 + halo.x * 0.1));
    sss.addColorStop(1, rgb(brightColor, 0.34 + tint * 0.5 + halo.x * 0.12));
    g.fillStyle = sss;
    g.fillRect(-bw, -bh, bw * 2, bh * 2);
    // İçten ışıma: ortası hafif aydınlık, ışık gövdenin içinden geliyor gibi.
    const inner = g.createRadialGradient(0, bh * 0.05, 0, 0, bh * 0.05, bw * 0.95);
    inner.addColorStop(0, "rgba(255,253,250,0.26)");
    inner.addColorStop(1, "rgba(255,253,250,0)");
    g.fillStyle = inner;
    g.fillRect(-bw, -bh, bw * 2, bh * 2);
    // Altta kapanma: zemine yakın kenar kararır, hacim okunur.
    const sub = g.createLinearGradient(0, bh * 0.35, 0, bh);
    sub.addColorStop(0, "rgba(30,22,26,0)");
    sub.addColorStop(1, "rgba(30,22,26,0.26)");
    g.fillStyle = sub;
    g.fillRect(-bw, -bh, bw * 2, bh * 2);
    // Kenarda bulanık renkli bant: kenarlar ortadan açık ve renkli (hamur hissi).
    g.filter = `blur(${Math.max(1, R * 0.1)}px)`;
    g.lineWidth = R * 0.26;
    g.strokeStyle = rgb(blend([255, 226, 214], color, 0.4 + tint * 0.5), 0.28 + halo.x * 0.36);
    g.stroke(body);
    // Alt kenarda yansıyan ışık: yol yukarı kaydırılıp çizilince yalnız alt iç kenarda bant kalır.
    g.translate(bw * 0.04, -bh * 0.09);
    g.lineWidth = R * 0.12;
    g.strokeStyle = rgb(blend([255, 255, 255], color, 0.6), 0.32 + halo.x * 0.45);
    g.stroke(body);
    g.translate(-bw * 0.04, bh * 0.09);
    g.filter = "none";
    // Tepede parlama: geniş yumuşak ışık + küçük keskin nokta.
    const upper = g.createRadialGradient(
      -bw * 0.32,
      -bh * 0.72,
      0,
      -bw * 0.32,
      -bh * 0.72,
      bw * 0.95,
    );
    upper.addColorStop(0, "rgba(255,255,255,0.85)");
    upper.addColorStop(0.5, "rgba(255,255,255,0.22)");
    upper.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = upper;
    g.fillRect(-bw, -bh, bw * 2, bh * 2);
    g.fillStyle = "rgba(255,255,255,0.7)";
    g.filter = `blur(${Math.max(0.5, R * 0.025)}px)`;
    g.beginPath();
    g.ellipse(-bw * 0.48, -bh * 0.62, bw * 0.17, bh * 0.075, -0.4, 0, Math.PI * 2);
    g.fill();
    g.filter = "none";
    // Yenileniyor: yukarıdan aşağı geçen ışık bandı (iki vuruşta bir).
    if (scan.x > 0.02) {
      const u = easeInOut(envelope(t, BEAT * 2));
      const y = -bh * 1.4 + u * bh * 2.8;
      const tb = g.createLinearGradient(0, y - bh * 0.4, 0, y + bh * 0.4);
      tb.addColorStop(0, "rgba(255,255,255,0)");
      tb.addColorStop(0.5, `rgba(255,255,255,${0.55 * scan.x})`);
      tb.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = tb;
      g.fillRect(-bw, y - bh * 0.4, bw * 2, bh * 0.8);
    }
    g.restore();
    g.lineWidth = Math.max(1, R * 0.025);
    g.strokeStyle = "rgba(255,255,255,0.55)";
    g.save();
    g.clip(new Path2D(`M${-bw} ${-bh} H${bw} V${-bh * 0.4} H${-bw} Z`));
    g.stroke(body);
    g.restore();

    // Alın ışığı.
    const iy = -bh - R * 0.16;
    const pulsing =
      status !== "bosta" && status !== "hata" && status !== "yenileniyor" && status !== "uyku";
    const pulse = pulsing
      ? 0.6 +
        0.4 * Math.sin((t / BEAT) * Math.PI * (status === "onay" || status === "cevap" ? 2 : 1))
      : 1;
    g.fillStyle = rgb(blend([170, 166, 158], color, Math.min(1, halo.x * 1.8)));
    g.shadowColor = rgb(color, 0.9 * halo.x * pulse);
    g.shadowBlur = R * 0.3;
    g.beginPath();
    g.arc(0, iy, R * 0.075, 0, Math.PI * 2);
    g.fill();
    g.shadowColor = "transparent";
    g.strokeStyle = "rgba(160,155,146,0.6)";
    g.lineWidth = R * 0.03;
    g.beginPath();
    g.moveTo(0, iy + R * 0.07);
    g.lineTo(0, -bh + R * 0.01);
    g.stroke();

    // Gözler.
    const search = R * 0.29;
    const gx = lookX.x * R * 0.16;
    const gy = R * 0.06 + lookY.x * R * 0.12;
    const ew = R * 0.2 * (1 + wide.x * 0.28);
    const normal = Math.max(0, 1 - happy.x - plain.x - closed.x);
    const eh = R * 0.42 * (1 + wide.x * 0.08) * (1 - squint.x * 0.5) * open;
    g.lineCap = "round";
    for (const direction of [-1, 1]) {
      const ex = direction * search + gx;
      if (normal > 0.02) {
        const h = Math.max(ew * 0.35, eh * normal);
        g.globalAlpha = Math.min(1, normal * 1.4);
        g.fillStyle = EYE;
        g.beginPath();
        g.roundRect(ex - ew / 2, gy - h / 2, ew, h, ew / 2);
        g.fill();
        if (open > 0.5) {
          g.fillStyle = "rgba(255,255,255,0.85)";
          g.beginPath();
          g.arc(ex + ew * 0.16, gy - h * 0.24, ew * 0.17, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.strokeStyle = EYE;
      g.lineWidth = R * 0.085;
      if (happy.x > 0.02) {
        g.globalAlpha = Math.min(1, happy.x);
        g.beginPath();
        g.arc(ex, gy + R * 0.08, ew * 0.95, Math.PI * 1.15, Math.PI * 1.85);
        g.stroke();
      }
      if (plain.x > 0.02) {
        g.globalAlpha = Math.min(1, plain.x);
        g.beginPath();
        g.moveTo(ex - ew * 0.9, gy + (direction > 0 ? -1 : 1) * R * 0.03);
        g.lineTo(ex + ew * 0.9, gy);
        g.stroke();
      }
      if (closed.x > 0.02) {
        g.globalAlpha = Math.min(1, closed.x);
        g.beginPath();
        g.arc(ex, gy - R * 0.05, ew * 0.85, Math.PI * 0.15, Math.PI * 0.85);
        g.stroke();
      }
      // Yanak allığı her zaman hafif (bulanık), mutlulukta belirginleşir.
      g.globalAlpha = (0.3 + happy.x * 0.3) * (1 - closed.x * 0.4);
      g.fillStyle = "rgb(242,138,140)";
      g.filter = `blur(${Math.max(1, R * 0.05)}px)`;
      g.beginPath();
      g.ellipse(direction * search * 1.62, gy + R * 0.2, R * 0.13, R * 0.07, 0, 0, Math.PI * 2);
      g.fill();
      g.filter = "none";
      g.globalAlpha = 1;
    }

    // Durum rozeti: başın sol üst köşesinde, gövdeyle birlikte hareket eder.
    if (badge.x > 0.01) {
      // Küçük kartta (1366: yüz ~77 px) rozet görece büyür (~15 → ~19 px) ve gözlere değmesin diye
      // köşeye kayar; 130 px ve üstünde (1920: ~135 px) onaylı ölçü.
      const small = Math.min(
        1,
        Math.max(0, (130 - Math.min(canvas.clientWidth, canvas.clientHeight)) / 50),
      );
      const rb =
        R * 0.32 * (1 + 0.3 * small) * (0.6 + 0.4 * Math.min(1, badge.x)) * (1 + badgeHit.x * 0.12);
      const rx = -bw * (0.74 + 0.08 * small);
      const ry = -bh * (0.78 + 0.1 * small);
      g.save();
      g.translate(rx, ry);
      g.globalAlpha = Math.min(1, badge.x);
      g.fillStyle = ground;
      g.beginPath();
      g.arc(0, 0, rb + R * 0.055, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = rgb(badgeColor);
      g.beginPath();
      g.arc(0, 0, rb, 0, Math.PI * 2);
      g.fill();
      g.scale(rb * (0.82 + 0.08 * small), rb * (0.82 + 0.08 * small));
      // Simge geçişi: eskisi 220 ms'de solar, yenisi ease-out ile gelir.
      const u = iconT < 0 ? 1 : exit((t - iconT) / 0.22);
      const main = Math.min(1, badge.x);
      if (oldIcon && u < 1) {
        g.globalAlpha = main * (1 - u);
        drawIcon(g, oldIcon, t, 1 + 0.25 * small);
      }
      if (icon) {
        g.globalAlpha = main * u;
        // Bitti: tik bir kez çizilir ve kalır (döngüde solmaz); diğer hâllerde ortak ritim.
        const st =
          status === "bitti" ? (reducedMotion ? BEAT : Math.min(t - statusT, BEAT * 1.5)) : t;
        drawIcon(g, icon, st, 1 + 0.25 * small);
      }
      g.restore();
      g.globalAlpha = 1;
    }
    g.restore();

    // Kıvılcımlar (görsel üretiyor, bitti): başın sağ üstünde sırayla parlayan dört köşeli yıldızlar.
    if (spark.x > 0.02) {
      const places: [number, number, number][] = [
        [0.62, -1.42, 0.2],
        [1.05, -1.1, 0.14],
        [0.25, -1.72, 0.12],
        [1.2, -1.6, 0.1],
      ];
      places.forEach(([x, y, s], i) => {
        const p = Math.max(0, Math.sin(((t - i * BEAT * 0.5) / LOOP) * Math.PI * 2));
        const k = R * s * (0.6 + 0.4 * p) * spark.x;
        g.globalAlpha = spark.x * (0.2 + 0.8 * p);
        g.fillStyle = status === "bitti" ? "rgba(255,255,255,0.95)" : rgb(color);
        g.save();
        g.translate(cx + x * R, by + y * R * 0.7);
        g.beginPath();
        for (let j = 0; j < 8; j++) {
          const rr = j % 2 ? k * 0.3 : k;
          const a = (j / 8) * Math.PI * 2;
          if (j) g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          else g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        g.closePath();
        g.fill();
        g.restore();
      });
      g.globalAlpha = 1;
    }
    g.restore();
  };

  const step = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, now - previous) / 1000);
    previous = now;
    t += dt;
    const h = TARGET[status];
    const k = 1 - Math.exp(-dt * 6);
    color = blend(color, colorOf(status), k);
    badgeColor = blend(badgeColor, colorOf(status), 1 - Math.exp(-dt * 14));
    tone.step(h.ton, dt);
    halo.step(h.halo, dt);
    wide.step(h.wide, dt);
    happy.step(h.happy, dt);
    plain.step(h.plain, dt);
    closed.step(h.kapali, dt);
    squint.step(h.squint, dt);
    spark.step(h.kivilcim, dt);
    badge.step(h.simge ? 1 : 0, dt);
    badgeHit.step(0, dt);
    scan.step(h.simge === "yenile" ? 1 : 0, dt);
    enlarge.step(above ? 1.03 : 1, dt);

    // Bakış.
    let bx = 0;
    let byH = 0;
    let zh = 0;
    let eh = 0;
    let breath = 0;
    switch (status) {
      case "bosta":
        if (t > nextLook) {
          lookTarget = rnd() < 0.35 ? [0, 0] : [(rnd() - 0.5) * 1.6, (rnd() - 0.5) * 0.8];
          nextLook = t + 1.6 + rnd() * 3.2;
        }
        [bx, byH] = lookTarget as [number, number];
        breath = Math.sin(t * 1.9) * 0.018;
        break;
      case "dusunuyor":
        bx = 0.65 + Math.sin(t * 0.9) * 0.15;
        byH = -0.85;
        eh = Math.sin(t * 1.3) * 0.08;
        break;
      case "okuyor": {
        // Satır başına bir vuruş: yavaşça sağa, hızla başa (sakkad); her satır biraz aşağı.
        const u = envelope(t, BEAT);
        const line = Math.floor(t / BEAT) % 3;
        bx = u < 0.82 ? -0.6 + 1.2 * (u / 0.82) : 0.6 - 1.2 * exit((u - 0.82) / 0.18);
        byH = 0.35 + line * 0.18;
        break;
      }
      case "web":
        bx = Math.sin((t / LOOP) * Math.PI * 2) * 0.95;
        byH = -0.25;
        break;
      case "duzenliyor":
        bx = -0.4 + 0.8 * easeInOut(envelope(t, BEAT * 2) * 1.15);
        byH = 0.75;
        zh = Math.abs(Math.sin((t / BEAT) * Math.PI * 2)) * 0.014;
        break;
      case "komut":
        bx = Math.sin(t * 0.7) * 0.12;
        byH = 0.55;
        zh = Math.abs(Math.sin((t / BEAT) * Math.PI)) * 0.01;
        break;
      case "test": {
        // Üç sonuca sırayla sıçrar (vuruş başına bir).
        const i = Math.floor(t / BEAT) % 3;
        bx = (i - 1) * 0.65;
        byH = 0.5;
        break;
      }
      case "belge":
        bx = Math.sin(t * 0.8) * 0.25;
        byH = 0.7;
        if (t - lastPage > LOOP) {
          lastPage = t;
          slope.v += 0.5;
        }
        break;
      case "render":
        bx = Math.sin(t * 0.6) * 0.15;
        byH = 0.05;
        breath = Math.sin(t * 1.4) * 0.016;
        break;
      case "gorsel":
        bx = 0.55;
        byH = -0.7;
        eh = Math.sin(t * 1.1) * 0.04;
        break;
      case "mesaj":
        bx = 0.55;
        byH = -0.2;
        if (t - lastPlane > BEAT * 3) {
          lastPlane = t;
          slope.v += 0.9;
          beat(0.4, -0.5);
        }
        break;
      case "yardimci":
        bx = Math.sin(t * 0.8) * 0.6;
        byH = -0.25;
        breath = Math.sin(t * 1.5) * 0.02;
        eh = Math.sin(t * 0.8) * 0.035;
        break;
      case "waiting":
        // Sabırla bekler: arada bir rozetteki kum saatine bakar, sonra öne döner.
        bx = 0.5 * Math.max(0, Math.sin(t * 0.45));
        byH = -0.55 * Math.max(0, Math.sin(t * 0.45));
        breath = Math.sin(t * 1.2) * 0.018;
        break;
      case "onay":
      case "cevap":
        bx = Math.sin(t * 1.3) * 0.2;
        byH = -0.1;
        if (t > nextJump) {
          jump.v += 3.2;
          beat(0.9, -1.2);
          badgeHit.v += 6;
          nextJump = t + BEAT * 2.5;
        }
        break;
      case "yenileniyor":
        breath = Math.sin(t * 1.1) * 0.025;
        break;
      case "uyku":
        breath = Math.sin(t * 1.1) * 0.03;
        break;
      case "bitti":
        break;
      case "hata":
        break;
    }
    lookX.step(bx, dt);
    lookY.step(byH, dt);

    if (status !== "yenileniyor" && status !== "hata" && status !== "uyku") {
      if (blinkStart < 0 && t > nextBlink) blinkStart = t;
      if (blinkStart >= 0) {
        const u = (t - blinkStart) / 0.16;
        open = u < 0.5 ? 1 - u * 2 * 0.92 : Math.min(1, 0.08 + (u - 0.5) * 2 * 0.92);
        if (u >= 1) {
          open = 1;
          blinkStart = -1;
          if (!doubleBlink && rnd() < 0.25) {
            doubleBlink = true;
            nextBlink = t + 0.12;
          } else {
            doubleBlink = false;
            nextBlink = t + 2.2 + rnd() * 3.8;
          }
        }
      }
    } else open = 1;

    sx.step(1 - breath * 0.5, dt);
    sy.step(1 + breath, dt);
    jump.step(zh, dt);
    if (jump.x < 0) {
      jump.x = 0;
      if (jump.v < -1) beat(Math.min(2.5, -jump.v * 0.5), Math.max(-2.5, jump.v * 0.6));
      jump.v = 0;
    }
    slope.step(eh, dt);
    tremble.step(0, dt);

    draw();
  };
  const loop = () => {
    if (release || waiting || reducedMotion) return;
    previous = performance.now();
    release = subscribeToFrame(step);
  };

  const observer = new ResizeObserver(([k]) => {
    const p = k?.devicePixelContentBoxSize?.[0];
    if (p) {
      pikselW = p.inlineSize;
      pikselH = p.blockSize;
    } else readMeasure();
    if (reducedMotion || waiting) draw();
  });
  try {
    observer.observe(canvas, { box: "device-pixel-content-box" });
  } catch {
    observer.observe(canvas);
  }
  // DPR değişip kutu boyu aynı kalırsa (ör. eski tarayıcı, yalnız content-box) yine ölç.
  let dprQuery: MediaQueryList | null = null;
  const dprChanged = () => {
    readMeasure();
    watchDpr();
    if (reducedMotion || waiting) draw();
  };
  const watchDpr = () => {
    dprQuery?.removeEventListener("change", dprChanged);
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprQuery.addEventListener("change", dprChanged);
  };
  watchDpr();
  // GPU bağlamı kaybolup geri gelince tuval boş döner; döngü durmuşsa (bekliyor, az hareket) hemen
  // yeniden çizilir, dönüyorsa sonraki karede zaten çizilir.
  const contextRestored = () => {
    if (reducedMotion || waiting) draw();
  };
  canvas.addEventListener("contextrestored", contextRestored);
  const card = canvas.closest(".group") ?? canvas;
  const over = (e: Event) => {
    above = e.type === "pointerenter";
    if (reducedMotion || waiting) {
      enlarge.x = above ? 1.03 : 1;
      enlarge.v = 0;
      draw();
    }
  };
  card.addEventListener("pointerenter", over);
  card.addEventListener("pointerleave", over);
  if (reducedMotion) draw();
  else loop();

  return {
    durum(d) {
      if (d === status) return;
      const old = status;
      status = d;
      statusT = t;
      const h = TARGET[d];
      if (h.simge !== icon) {
        oldIcon = icon;
        icon = h.simge;
        iconT = t;
        if (oldIcon && icon) badgeHit.v += 5;
      }
      if (reducedMotion) {
        color = colorOf(d);
        badgeColor = colorOf(d);
        for (const [y, v] of [
          [tone, h.ton],
          [halo, h.halo],
          [wide, h.wide],
          [happy, h.happy],
          [plain, h.plain],
          [closed, h.kapali],
          [squint, h.squint],
          [spark, h.kivilcim],
          [badge, h.simge ? 1 : 0],
          [scan, h.simge === "yenile" ? 1 : 0],
        ] as [Spring, number][])
          y.x = v;
        iconT = -1;
        draw();
        return;
      }
      beat(1.4, -1.8);
      blinkStart = t;
      if (d === "bitti") {
        jump.v += 4.2;
        beat(-1, 2);
      }
      if (d === "hata") tremble.v += 2.4;
      if (d === "onay" || d === "cevap") nextJump = t + 0.25;
      if (d === "mesaj") lastPlane = t;
      if (d === "belge") lastPage = t;
      // Uyanış: yenilenme ya da uyku bitince gerinir.
      if (old === "yenileniyor" || old === "uyku") beat(-1.2, 2.2);
    },
    wait(b) {
      waiting = b;
      if (b) {
        release?.();
        release = null;
      } else loop();
    },
    stop() {
      release?.();
      release = null;
      observer.disconnect();
      dprQuery?.removeEventListener("change", dprChanged);
      canvas.removeEventListener("contextrestored", contextRestored);
      card.removeEventListener("pointerenter", over);
      card.removeEventListener("pointerleave", over);
      watchTheme.disconnect();
      systemTheme.removeEventListener("change", themeChanged);
    },
  };
}
