// 3B ajan karakterinin pozları (saf): her yüz hâli için gövde, kol, bacak ve göz (ifade) hedefleri.
// Motor (face-3d.ts) bu hedefleri yaylarla kovalar; hâl değişince poz bir hâlden ötekine akar ve
// geçiş her an kesilebilir. Hâller hareketle değil pozla, gözle ve renkle ayrışır: sürekli döngü
// yalnız yavaş bir soluk ve küçük bir vurgudur (NEFES), büyük hareket yalnız seyrek hâllerin
// girişinde bir kez oynar (bitti, onay, hata, mesaj). Açılar radyan, uzunluklar sahne birimi
// (karakterin gövdesi 1,2 × 0,8 × 0,7).
import { LOOP, type FaceStatus } from "./face-state";

/** Göz biçimi: 0 dikdörtgen (asıl), 1 gülen yay, 2 çarpı. Yayla akmaz; motor göz kırparken değiştirir. */
export type EyeShape = 0 | 1 | 2;

export interface Pose {
  /** Yerden yükseklik (zıplama). */
  y: number;
  /** Çömelme 0..1: gövde bacakların üstüne iner. */
  comel: number;
  /** Dikey ezilme/uzama (1 = doğal). */
  ez: number;
  /** Öne eğilme (+ öne). */
  one: number;
  /** Yana yatma (+ sağa). */
  yana: number;
  /** Kendi ekseninde dönüş (+ bakana göre sağa bakar). */
  don: number;
  /** Kollar: yukarı kaldırma (+ yukarı) ve öne uzatma. */
  kolSol: number;
  kolSag: number;
  kolOn: number;
  /** Dört ayağın yerden kalkışı (soldan sağa). */
  foot: [number, number, number, number];
  /** Gözler: boy ve en çarpanı (1 = doğal; boy 0,1 kapalı çizgi), eğim (+ kızgın/odaklı, − üzgün). */
  gozBoy: number;
  gozEn: number;
  gozEgim: number;
  /** Bakış −1..1: gözler yüzde kayar (+ sağa, + yukarı). */
  bakisX: number;
  bakisY: number;
  eyeShape: EyeShape;
  /** Durum renginde ışık 0..1 (kenar ışığı ve yerdeki ışık havuzu). */
  isik: number;
  /** Başın üstünde kıvılcım 0..1. */
  kivilcim: number;
}

export const POSE_FIELDS = [
  "y",
  "comel",
  "ez",
  "one",
  "yana",
  "don",
  "kolSol",
  "kolSag",
  "kolOn",
  "gozBoy",
  "gozEn",
  "gozEgim",
  "bakisX",
  "bakisY",
  "isik",
  "kivilcim",
] as const satisfies readonly (keyof Pose)[];

/** Sürekli döngünün temel periyodu (sn): bir soluk. Vurgular bunun katlarıdır. */
export const BREATH = LOOP * 1.6;

const TAU = Math.PI * 2;
const sin = (t: number, period: number, phase = 0) => Math.sin((t / period + phase) * TAU);
const fraction = (x: number) => ((x % 1) + 1) % 1;
const soft = (x: number) => x * x * (3 - 2 * x);
const limit = (x: number) => Math.min(1, Math.max(0, x));

const BASE: Pose = {
  y: 0,
  comel: 0,
  ez: 1,
  one: 0,
  yana: 0,
  don: 0,
  kolSol: 0,
  kolSag: 0,
  kolOn: 0,
  foot: [0, 0, 0, 0],
  gozBoy: 1,
  gozEn: 1,
  gozEgim: 0,
  bakisX: 0,
  bakisY: 0,
  eyeShape: 0,
  isik: 0.6,
  kivilcim: 0,
};

/**
 * Hâlin t anındaki hedef pozu. `tg` hâle girileli geçen süre (giriş hareketleri: sıçrama, sarsılma),
 * `tohum` kişiye özgü faz ve tempo (altı çalışan aynı anda aynı hareketi yapmasın). `durgun` az
 * hareket tercihinde döngüsüz, hâlin en okunur anını verir.
 * Karakter her hâlde yüzü bakana dönük kalır (dönüş en çok ~0,5 rad): ifade gözlerden okunur.
 */
export function pose(d: FaceStatus, t: number, tg: number, seed = 0, idle = false): Pose {
  const f = seed * 0.137;
  // Kişiye özgü tempo (±%8): fazı ayrı başlayan kartlar zamanla da aynı ritme oturmaz.
  const tempo = 1 + (((seed * 7) % 5) - 2) * 0.04;
  const p: Pose = { ...BASE, foot: [0, 0, 0, 0] };
  /** Yavaş salınım −1..1: periyot NEFES × kat. */
  const n = (kat = 1, phase = 0) => (idle ? 0 : sin(t, BREATH * kat * tempo, phase + f));
  /** Giriş zarfı 1→0: hâle girince `sure` içinde söner. */
  const enter = (duration: number) => (idle ? 0 : 1 - soft(limit(tg / duration)));
  // Soluk: her hâlde çok hafif; hâlin kendi ezilmesinin üstüne biner.
  const faint = n();
  let breathAmplitude = 0.012;

  switch (d) {
    case "bosta": {
      // Sakin durur; arada bir gözleriyle yana bakar.
      p.isik = 0.3;
      const look = idle ? 0 : soft(Math.max(0, sin(t, LOOP * 4, f) * 2 - 1));
      const direction = Math.floor(t / (LOOP * 4) + f) % 2 ? 1 : -1;
      p.bakisX = look * 0.85 * direction;
      p.don = look * 0.06 * direction;
      p.kolSol = p.kolSag = faint * 0.03;
      break;
    }
    case "dusunuyor":
      // Başını yana yatırır, gözler yukarı köşede; bir kolu "çenede".
      p.yana = 0.17 + n(1.25) * 0.02;
      p.one = -0.12;
      p.don = 0.16;
      p.kolSag = 1.05 + n(1, 0.1) * 0.04;
      p.kolOn = 0.45;
      p.kolSol = -0.2;
      p.bakisX = 0.75 + n(2, 0.2) * 0.2;
      p.bakisY = 0.9;
      p.gozBoy = 0.8;
      break;
    case "okuyor": {
      // Kitap tutar gibi iki kolu önde; öne eğilir, gözler satırı soldan sağa okur, yumuşakça başa döner.
      const u = fraction(t / (BREATH * tempo) + f);
      const line = u < 0.82 ? -1 + (u / 0.82) * 2 : 1 - soft((u - 0.82) / 0.18) * 2;
      p.one = 0.26;
      p.bakisX = idle ? -0.4 : line * 0.8;
      p.don = p.bakisX * 0.04;
      p.bakisY = -0.7;
      p.gozBoy = 0.95;
      p.gozEn = 0.9;
      p.kolSol = p.kolSag = 0.35;
      p.kolOn = 1.0;
      break;
    }
    case "web":
      // Gözler iri; gözleriyle etrafı arar, baş hafifçe izler.
      p.one = 0.06;
      p.don = idle ? 0.12 : n(1.25) * 0.07;
      p.bakisX = idle ? 0.6 : n(1.25, 0.06) * 0.85;
      p.ez = 1.04;
      p.gozBoy = 1.18;
      p.gozEn = 1.12;
      break;
    case "duzenliyor":
      // Yazar: öne eğik, gözler işte, kollar sırayla hafifçe vurur.
      p.one = 0.2;
      p.kolOn = 0.75;
      p.kolSol = idle ? 0.3 : 0.16 + n(0.375) * 0.1;
      p.kolSag = idle ? 0.08 : 0.16 - n(0.375) * 0.1;
      p.bakisY = -0.75;
      p.bakisX = n(1.5) * 0.3;
      p.gozBoy = 0.62;
      p.gozEn = 1.1;
      p.gozEgim = 0.12;
      p.isik = 0.8;
      break;
    case "komut":
      // Koşu duruşu: komut "koşuyor". Yandan görünür, öne eğik, kollar koşar gibi ters yönde,
      // ön ayak adımda; girişte öne hamle yapıp yerine oturur, sonra kollar ağır ağır yer değiştirir.
      p.don = 0.52;
      p.one = 0.22 + enter(0.6) * 0.1;
      p.foot[0] = 0.07;
      p.kolOn = 0.6;
      p.kolSag = 0.5 + n(0.625) * 0.1;
      p.kolSol = -0.4 - n(0.625) * 0.1;
      p.bakisX = 0.5;
      p.gozBoy = 0.8;
      p.gozEn = 1.08;
      p.gozEgim = 0.14;
      p.isik = 0.8;
      break;
    case "test":
      // Sırayla denetler: hafif öne eğik, bakışı satırdan satıra atlar; girişte bir kez baş sallar.
      p.one = 0.1 + enter(0.5) * 0.1;
      p.bakisX = idle ? 0 : (Math.floor(t / (LOOP * 0.5 * tempo) + f) % 4) * 0.5 - 0.75;
      p.bakisY = -0.3;
      p.kolSol = -0.35;
      p.kolSag = -0.35;
      // Kaygılı, dikkatli bakış: gözlerin dış ucu aşağıda (komutun çatık bakışının tersi).
      p.gozBoy = 0.9;
      p.gozEgim = -0.24;
      p.isik = 0.8;
      break;
    case "belge":
      // Yazı yazar: bakışı kâğıtta, tek kol satır boyunca ağır ağır gider gelir.
      p.one = 0.2;
      p.yana = -0.15;
      p.kolSag = 0.3 + n(0.625) * 0.08;
      p.kolSol = -0.4;
      p.kolOn = 0.9;
      p.bakisX = 0.5 + n(0.625) * 0.3;
      p.bakisY = -0.85;
      p.gozBoy = 0.8;
      p.gozEn = 0.82;
      p.isik = 0.8;
      break;
    case "render":
      // Sergilenen ürün gibi çok ağır sağa sola döner (yüzü hep görünür); gözler yarı kapalı, sakin.
      p.don = idle ? 0.2 : n(2) * 0.14;
      p.gozBoy = 0.5;
      p.kolSol = p.kolSag = 0.1;
      p.ez = 1.02;
      break;
    case "gorsel":
      // Neşeli: başı hafif yatık, kollar açık, gülen gözler, kıvılcımlar; ağır ağır salınır.
      p.yana = 0.06 + n() * 0.015;
      p.kolSol = 0.7 + n() * 0.04;
      p.kolSag = 0.7 - n() * 0.04;
      p.eyeShape = 1;
      p.kivilcim = 1;
      break;
    case "mesaj":
      // El sallar: girişte iki kez sallar, sonra kol yukarıda hafifçe gidip gelir.
      p.yana = -0.09;
      p.kolSag = 1.25 + n(0.625) * 0.07 + enter(1) * (idle ? 0 : sin(tg, 0.5)) * 0.28;
      p.kolSol = 0.05;
      p.bakisX = 0.3;
      p.gozBoy = 1.08;
      p.isik = 0.8;
      break;
    case "yardimci":
      // Bekler: kollar aşağıda, gözleriyle ağır ağır sağa sola bakınır.
      p.bakisX = idle ? -0.7 : n(1.5) * 0.85;
      p.don = idle ? -0.08 : n(1.5) * 0.05;
      p.kolSol = p.kolSag = -0.45;
      p.bakisY = 0.35;
      p.gozBoy = 0.72;
      p.isik = 0.6;
      break;
    case "waiting": {
      // Sabırla bekler: kollar aşağıda önde birleşik, başı hafif yana yatık, gözler sakin; arada bir
      // başının üstündeki kum saatine (rozet) bakıp öne döner. Boştakinden (nötr) ve yardımcı
      // beklemesinden (kollar aşağıda, sağa sola bakınır) ayrı.
      const glance = idle ? 0 : soft(Math.max(0, sin(t, BREATH * 2.5 * tempo, f) * 2 - 1));
      p.one = 0.04;
      p.yana = -0.06 + n(1.5) * 0.015;
      p.kolSol = p.kolSag = -0.25;
      p.kolOn = 0.9;
      p.gozBoy = 0.74;
      p.gozEn = 1.04;
      p.bakisX = -0.15 + glance * 0.5;
      p.bakisY = -0.15 + glance * 0.55;
      p.don = glance * 0.05;
      p.isik = 0.45;
      break;
    }
    case "onay": {
      // Dikkat çeker: gözler iri, iki kol havada, doğrudan size bakar; girişte bir kez zıplar.
      const u = limit(tg / 0.5);
      const z = idle || u >= 1 ? 0 : Math.sin(u * Math.PI);
      p.y = z * 0.1;
      p.ez = 1.05 + z * 0.04;
      p.kolSol = 1.15 + n(0.625, 0.25) * 0.05;
      p.kolSag = 1.15 - n(0.625, 0.25) * 0.05;
      p.gozBoy = 1.22;
      p.gozEn = 1.18;
      p.isik = 1;
      break;
    }
    case "cevap":
      // Soru sorar gibi başını yatırır, tek kolu kalkık; size bakar.
      p.yana = 0.18 + n() * 0.02;
      p.ez = 1.03;
      p.kolSag = 1.0 + n(0.625) * 0.05;
      p.gozBoy = 1.15;
      p.gozEn = 1.1;
      p.isik = 1;
      break;
    case "hata": {
      // Çöker ve yana yığılır; gözler çarpı, kollar düşük. Girişte bir kez sarsılır, sonra durur.
      const sars = idle ? 0 : Math.exp(-tg * 3.2) * Math.sin(tg * 26);
      p.comel = 0.6;
      p.one = 0.1;
      p.yana = -0.2 + sars * 0.14;
      p.ez = 0.92;
      p.don = sars * 0.2;
      p.kolSol = -0.75;
      p.kolSag = -0.6;
      p.eyeShape = 2;
      p.isik = 0.85;
      break;
    }
    case "yenileniyor":
      // Gözler kapalı, hafif çökük; yüzü bakana dönük, ağır ağır sağa sola döner.
      p.don = n() * 0.1;
      p.gozBoy = 0.12;
      p.gozEn = 1.15;
      p.comel = 0.15;
      p.isik = 0.45;
      break;
    case "bitti": {
      // Sevinç: girişte bir kez sıçrar, kollar havada, gülen gözler; kıvılcım bir kez parlar ve söner.
      const u = limit(tg / 0.7);
      const z = idle || u >= 1 ? 0 : Math.sin(u * Math.PI) * (1 - u * 0.3);
      p.y = z * 0.16;
      p.ez = 1 + z * 0.08;
      p.kolSol = p.kolSag = 1.05 + enter(1.2) * 0.25;
      p.eyeShape = 1;
      p.kivilcim = idle ? 1 : 1 - soft(limit((tg - 0.9) / 0.9));
      p.isik = 0.9;
      break;
    }
    case "uyku":
      // Yere oturur, gözler kapalı çizgi, ağır soluk.
      p.comel = 0.92;
      p.ez = 0.95;
      breathAmplitude = 0.022;
      p.one = 0.06;
      p.yana = 0.05;
      p.kolSol = p.kolSag = -0.5;
      p.gozBoy = 0.1;
      p.gozEn = 1.2;
      p.isik = 0;
      break;
  }
  p.ez += faint * breathAmplitude;
  return p;
}

/** İki pozun farkı (test ve denetim için): alanların mutlak farkları toplamı. */
export function poseDifference(a: Pose, b: Pose): number {
  let f = 0;
  for (const k of POSE_FIELDS) f += Math.abs(a[k] - b[k]);
  for (let i = 0; i < 4; i++) f += Math.abs(a.foot[i]! - b.foot[i]!);
  if (a.eyeShape !== b.eyeShape) f += 1;
  return f;
}
