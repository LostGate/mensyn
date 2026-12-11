// 3B ajan karakteri (three.js, React'ten bağımsız): yumuşak silikon gövdeli isteğe bağlı model.
// Altı kart tek bir WebGL çizicisini paylaşır: her yüz kendi pozunu ve durum ışığını verir, sahne
// çizilir ve sonuç o yüzün 2B tuvaline aktarılır (tek GPU bağlamı). Model, pişirilmiş ışık haritaları
// ve ayrıntı dokuları public/yuz3b altında; nasıl üretildikleri tools/yuz3b/build.py'de (ikisi de açık kaynak
// paketinde yok).
// Pozlar face-pose.ts'te (saf); burada yaylar hedefi kovalar, hâl değişimi her an kesilebilir.
// WebGL açılamazsa, model pakette yoksa (açık kaynak paketi: WORKSPACE_FACE_3D=0) ya da dosyalar
// yüklenemezse 2B yüz (face-engine.ts) devralır.
import type * as T from "three";
import { subscribeToFrame } from "./frame-clock";
import { bodyColored, type FaceStatus } from "./face-state";
import {
  Spring,
  statusIcon,
  colorOf,
  drawIcon,
  startFace,
  type Rgb,
  type Icon,
  type FaceEngine,
} from "./face-engine";
import { POSE_FIELDS, pose, type EyeShape, type Pose } from "./face-pose";

const ROOT = "/yuz3b/";
const LEG = 0.2; // bacak boyu = gövde tabanının yerden yüksekliği
const CROUCHING = 0.17;
/** Karakter çok hafif yandan görünür (derinlik okunur, yüz bakana dönük kalır); `don` buna eklenir. */
const BASE_YAW = -0.14;
const FOV = 18;
// Çerçeve: ayakların altında gölge ve ışık havuzu için pay, başın üstünde zıplama payı.
// Tuval kart başlığının arkasına uzanıyorsa (üst pay) zıplama payı orasıdır: karakter dururken
// başlığın altında kalır, görünen bölge [ALT_DAR, UST_DAR] olur. Bölge karakterden geniş tutulur:
// karakter kartta ferah durur, kalkan kol ve kıvılcım başlığa girmez.
const BOTTOM = -0.3;
const TOP = 1.3;
const BOTTOM_NARROW = -0.38;
const TOP_NARROW = 1.32;
const HALF_WIDTH = 1.1;
const SLOPE = (8 * Math.PI) / 180;
// Gözlerin yüzdeki yeri (gövde çerçevesinde) ve bakışla kayma payı; ölçüler tools/yuz3b/build.py çıktısı.
const EYE_X = 0.35;
const EYE_Y = 0.7 - LEG;
const EYE_Z = 0.367;
const GLANCE_X = 0.05;
const GLANCE_PATH = 0.045;
const GROUND: [number, number] = [3.2, 2.4];
const BODY_SECONDS = 0.9; // gövde renginin değişme süresi
// Rozet simgesinin saati: simge döngüleri yarı hızda (imleç 1,2 sn'de bir yanar, ok 2,4 sn'de döner).
const BADGE_SPEED = 0.5;
// Kıvılcım parıltısının periyodu (sn): yavaşça parlayıp kısılır, sönmez.
const SPARK_SECONDS = 3.2;
// Yay adımının üst sınırı (sn) ve bir hâle "geri dönüş" sayılan en uzun ayrılık.
const SPRING_STEP = 1 / 90;
const RETURN_SECONDS = 1.5;
// Yeni hâl bu kadar kalınca uygulanır; daha kısa süren değişim "anlık titreme" sayılır ve yok sayılır.
const INSTANT_SECONDS = 0.1;
const EYE_NAMES = ["eye", "arc", "xx"] as const; // GozBicimi sırasıyla

type Ratio = [number, number, number];
// Pişirmedeki gövde rengi (build.py SKIN 0xc96b4f), doğrusal. Pişmiş ışık bu renkle çarpılmış
// geldiği için gövdeyi başka renge çevirmek, haritayı (yeni renk / bu renk) oranıyla çarpmaktır:
// ton geçişleri, gölgeler ve yüzey altı saçılma aynen kalır.
const SKIN: Ratio = [0.584, 0.147, 0.078];
const SKIN_LIGHT = 0.25; // gövdenin her renkte hedef parlaklığı (gözler aynı karşıtlıkla okunur)
const linear = (v: number) => {
  const x = v / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
/** Hâlin gövde rengi, pişmiş turuncuya oran olarak ([1,1,1] = turuncu). */
export function bodyRatio(d: FaceStatus): Ratio {
  if (!bodyColored(d)) return [1, 1, 1];
  const c = colorOf(d).map(linear) as Ratio;
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const k = SKIN_LIGHT / L;
  return c.map((x, i) => Math.max(0.02, (L + (x - L) * 1.3) * k) / SKIN[i]!) as Ratio;
}

interface Drawing {
  pose: Pose;
  /** Şu an görünen göz biçimi ve açıklığı (kırpma ve biçim değişimi dahil boy çarpanı). */
  shape: EyeShape;
  openEye: number;
  renk: Rgb;
  buyut: number;
  /** Gövde rengi: eski ve yeni oran, aradaki geçiş 0→1 (renk ayaklardan başa doğru yükselir). */
  bodyA: Ratio;
  bodyB: Ratio;
  transition: number;
  /** Tuvalin üstünde, karakterin dururken girmediği pay (cihaz pikseli). */
  upper: number;
}

interface Scene {
  /** Pozu ortak çiziciye çizer; bağlam kayıpsa false. */
  draw(W: number, H: number, c: Drawing): boolean;
  /** Son çizilen kareyi hedef tuvale aktarır. */
  transfer(g: CanvasRenderingContext2D): void;
  /** Sahne noktasının tuvaldeki yeri (son `ciz` çağrısının kamerasıyla). */
  projection(x: number, y: number, z: number): [number, number];
  /** 1 sahne biriminin tuvaldeki piksel karşılığı (karakterin derinliğinde). */
  scale(): number;
}

let scenePromise: Promise<Scene | null> | null = null;
function getScene(): Promise<Scene | null> {
  if (process.env.WORKSPACE_FACE_3D === "0") return Promise.resolve(null);
  scenePromise ??= setupScene().catch(() => null);
  return scenePromise;
}

function setupEnvironment(THREE: typeof T, r: T.WebGLRenderer): T.Texture {
  // Yalnız parlamalar için karanlık stüdyo: sol-üstte büyük yumuşak kutu ışık (silikonun geniş
  // parlaması), arkada iki kenar şeridi, önde göz parlaması. Dağınık ışık pişmiş haritadan gelir.
  const s = new THREE.Scene();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(20, 20, 20),
    new THREE.MeshBasicMaterial({ color: 0x0b0a09, side: THREE.BackSide }),
  );
  s.add(box);
  const panel = (
    w: number,
    h: number,
    place: [number, number, number],
    color: number,
    k: number,
  ) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(k),
        side: THREE.DoubleSide,
      }),
    );
    m.position.set(...place);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(7, 5, [-5.5, 6.5, 4.5], 0xfff6ee, 9);
  panel(1.6, 9, [8.5, 3, -3.5], 0xe6eeff, 10);
  panel(1.2, 7, [-9, 2, -3.5], 0xffe2cc, 4);
  panel(3, 2, [-3, 3.2, 8.5], 0xffffff, 5);
  panel(16, 16, [0, -7, 0], 0xa5502f, 0.35);
  const pm = new THREE.PMREMGenerator(r);
  const texture = pm.fromScene(s, 0.03).texture;
  pm.dispose();
  s.traverse((o) => {
    const m = o as T.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    (m.material as T.Material).dispose();
  });
  return texture;
}

async function setupScene(): Promise<Scene | null> {
  const [THREE, { GLTFLoader }] = await Promise.all([
    import("three"),
    import("three/examples/jsm/loaders/GLTFLoader.js"),
  ]);
  const canvas = document.createElement("canvas");
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setPixelRatio(1);
  r.toneMapping = THREE.NeutralToneMapping;
  r.setScissorTest(true);
  r.setClearColor(0x000000, 0);

  const load = new THREE.TextureLoader();
  const [gltf, light, ao, normal, roughness, groundTexture] = await Promise.all([
    new GLTFLoader().loadAsync(ROOT + "claude-bot.glb"),
    load.loadAsync(ROOT + "isik.png"),
    load.loadAsync(ROOT + "ao.png"),
    load.loadAsync(ROOT + "normal.png"),
    load.loadAsync(ROOT + "puruz.png"),
    load.loadAsync(ROOT + "zemin.png"),
  ]);
  light.colorSpace = THREE.SRGBColorSpace;
  groundTexture.colorSpace = THREE.SRGBColorSpace;
  // Atlas haritaları mip'siz: ada kenarlarından komşu adaya taşma olmasın.
  for (const t of [light, ao]) {
    t.flipY = false;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
  }
  for (const t of [normal, roughness]) {
    t.flipY = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(14, 14);
    t.anisotropy = 4;
  }

  const scene = new THREE.Scene();
  scene.environment = setupEnvironment(THREE, r);
  // Yüzey rengi siyah: dağınık ışık ve yüzey altı saçılma Cycles'ta pişirilmiş haritadan (isik.png)
  // gelir; canlı ışıklar yalnız parlama ekler. Anahtar, pişirmedeki ana ışıkla aynı yönde.
  const key = new THREE.DirectionalLight(0xfff6ec, 2.2);
  key.position.set(-1.7, 2.3, 1.9);
  scene.add(key);
  // Durum renginde kenar ışığı: arkadan sağ üstten parlama + gölgelendiricide kenar ışıması.
  const edge = new THREE.DirectionalLight(0xffffff, 0);
  edge.position.set(2.2, 2.0, -2.4);
  scene.add(edge);

  const u = {
    uEdge: { value: new THREE.Color() },
    uEdgePower: { value: 0 },
    uEdgeDirection: { value: new THREE.Vector3(0.62, 0.5, -0.15).normalize() },
    uBodyA: { value: new THREE.Vector3(1, 1, 1) },
    uBodyB: { value: new THREE.Vector3(1, 1, 1) },
    uTransition: { value: 1 },
  };
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x000000,
    emissive: 0xffffff,
    emissiveMap: light,
    emissiveIntensity: 1.08,
    normalMap: normal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: roughness,
    roughness: 0.82,
    metalness: 0,
    aoMap: ao,
    sheen: 0.7,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(0xffb090),
  });
  bodyMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vYuk;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvYuk = (modelMatrix * vec4(transformed, 1.0)).y;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec3 uKenar; uniform float uKenarGuc; uniform vec3 uKenarYon;\nuniform vec3 uGovdeA; uniform vec3 uGovdeB; uniform float uGecis; varying float vYuk;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          // Renk değişimi ayaklardan başa yükselen yumuşak bir dalga; dalganın önü hafifçe parlar.
          float on = mix(-0.5, 2.2, uGecis);
          float yeni = 1.0 - smoothstep(on - 0.7, on, vYuk);
          float dalga = yeni * (1.0 - yeni) * 4.0;
          totalEmissiveRadiance *= mix(uGovdeA, uGovdeB, yeni) * (1.0 + dalga * 0.12);
        }
        {
          vec3 bakan = normalize(vViewPosition);
          float sinir = pow(1.0 - saturate(dot(normal, bakan)), 3.0);
          float yon = smoothstep(-0.1, 0.8, dot(normal, uKenarYon));
          totalEmissiveRadiance += uKenar * uKenarGuc * sinir * yon;
        }`,
      );
  };
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x050404,
    roughness: 0.22,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = LEG;
  root.add(body);
  scene.add(root);
  const part = new Map<string, T.Mesh>();
  const place = new Map<string, T.Vector3>();
  const eyeTemplate = new Map<string, T.BufferGeometry>();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const source = o as T.Mesh;
    if (!source.isMesh) return;
    if ((EYE_NAMES as readonly string[]).includes(o.name)) {
      eyeTemplate.set(o.name, source.geometry);
      return;
    }
    const m = new THREE.Mesh(source.geometry, bodyMat);
    const p = source.getWorldPosition(new THREE.Vector3());
    if (o.name.startsWith("leg")) {
      root.add(m);
      place.set(o.name, new THREE.Vector3(p.x, 0, p.z));
    } else {
      body.add(m);
      m.position.set(p.x, p.y - LEG, p.z);
      place.set(o.name, m.position.clone());
    }
    part.set(o.name, m);
  });
  const get = (name: string) => {
    const m = part.get(name);
    if (!m) throw new Error("yuz3b: eksik parça " + name);
    return m;
  };
  const legs = [0, 1, 2, 3].map((i) => get("leg" + i));
  const hip = [0, 1, 2, 3].map((i) => place.get("leg" + i)!);
  const armLeft = get("armL");
  const armRight = get("armR");
  const armY = place.get("armL")!.y;
  // Gözler: her yanda üç biçim (dikdörtgen, yay, çarpı); yalnız biri görünür.
  const eyes = [-1, 1].map((direction) => {
    const group = new THREE.Group();
    const shapes = EYE_NAMES.map((name) => {
      const geo = eyeTemplate.get(name);
      if (!geo) throw new Error("yuz3b: eksik göz " + name);
      const m = new THREE.Mesh(geo, eyeMat);
      group.add(m);
      return m;
    });
    body.add(group);
    return { grup: group, shapes, direction };
  });

  // Zemin: pişirilmiş temas gölgesi (alfa) + gövdeden zemine vuran sıcak renk (toplanır).
  const GROUND_COLOR = new THREE.Color(0xd9805f).multiplyScalar(0.14);
  const groundMat = new THREE.MeshBasicMaterial({
    map: groundTexture,
    color: GROUND_COLOR.clone(),
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(...GROUND), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.001;
  scene.add(ground);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40);
  const tan = Math.tan((FOV * Math.PI) / 360);
  let loss = false;
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    loss = true;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    scene.environment = setupEnvironment(THREE, r);
    loss = false;
  });

  let lastW = 1;
  let lastH = 1;
  let distance = 10;
  const v = new THREE.Vector3();
  const color = new THREE.Color();

  return {
    draw(W, H, c) {
      if (loss) return false;
      if (canvas.width < W || canvas.height < H) {
        r.setSize(Math.max(canvas.width, W), Math.max(canvas.height, H), false);
      }
      const p = c.pose;
      root.position.y = p.y;
      root.rotation.y = BASE_YAW + p.don;
      body.position.y = LEG - p.comel * CROUCHING;
      const side = 1 / Math.sqrt(p.ez);
      body.scale.set(side, p.ez, side);
      body.rotation.set(p.one, 0, -p.yana);
      body.updateMatrix();
      for (let i = 0; i < 4; i++) {
        v.copy(hip[i]!).applyMatrix4(body.matrix);
        const b = legs[i]!;
        b.position.copy(v);
        b.scale.y = Math.max(0.08, (v.y - p.foot[i]!) / LEG);
      }
      // Kalkan kol omuzdan yukarı kayar ve uzar: kısa kol önden bakınca da "havada" okunur.
      const kS = Math.max(0, p.kolSag);
      const kL = Math.max(0, p.kolSol);
      armRight.rotation.set(0, -p.kolOn, p.kolSag * 0.8);
      armLeft.rotation.set(0, p.kolOn, -p.kolSol * 0.8);
      armRight.position.y = armY + kS * 0.2;
      armLeft.position.y = armY + kL * 0.2;
      armRight.scale.x = 1 + kS * 0.4;
      armLeft.scale.x = 1 + kL * 0.4;
      for (const g of eyes) {
        g.grup.position.set(
          g.direction * EYE_X + p.bakisX * GLANCE_X,
          EYE_Y + p.bakisY * GLANCE_PATH,
          EYE_Z,
        );
        g.grup.rotation.set(-0.1, 0, g.direction * p.gozEgim);
        g.grup.scale.set(p.gozEn, Math.max(0.07, p.gozBoy * c.openEye), 1);
        for (let i = 0; i < g.shapes.length; i++) g.shapes[i]!.visible = i === c.shape;
      }
      // Zıplayınca gölge ve yansıma solar, dağılır.
      groundMat.opacity = Math.max(0, 1 - p.y * 2.2);
      ground.scale.setScalar(1 + p.y * 0.5);
      color.setRGB(c.renk[0] / 255, c.renk[1] / 255, c.renk[2] / 255, THREE.SRGBColorSpace);
      edge.color.copy(color);
      edge.intensity = p.isik * 4;
      u.uEdge.value.copy(color);
      u.uEdgePower.value = p.isik * 2.6;
      u.uBodyA.value.fromArray(c.bodyA);
      u.uBodyB.value.fromArray(c.bodyB);
      u.uTransition.value = c.transition;
      // Zemine vuran renk de gövdeyle birlikte döner.
      const g = Math.min(1, Math.max(0, c.transition * 1.4 - 0.2));
      groundMat.color.setRGB(
        GROUND_COLOR.r * (c.bodyA[0] + (c.bodyB[0] - c.bodyA[0]) * g),
        GROUND_COLOR.g * (c.bodyA[1] + (c.bodyB[1] - c.bodyA[1]) * g),
        GROUND_COLOR.b * (c.bodyA[2] + (c.bodyB[2] - c.bodyA[2]) * g),
      );

      const ratio = W / H;
      const sub = c.upper > 0 ? BOTTOM_NARROW : BOTTOM;
      const upper = c.upper > 0 ? TOP_NARROW : TOP;
      const region = Math.max(0.2, 1 - c.upper / H); // karakterin durduğu bölgenin tuvaldeki payı
      distance = Math.max((upper - sub) / (2 * region * tan), HALF_WIDTH / (tan * ratio)) / c.buyut;
      // Bölgenin ortası tuvalin ortasından üst payın yarısı kadar aşağıdadır.
      const glance = (sub + upper) / 2 + (c.upper / H) * distance * tan;
      camera.aspect = ratio;
      camera.position.set(0, glance + Math.sin(SLOPE) * distance, Math.cos(SLOPE) * distance);
      camera.lookAt(0, glance, 0);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      lastW = W;
      lastH = H;
      r.setViewport(0, 0, W, H);
      r.setScissor(0, 0, W, H);
      r.render(scene, camera);
      return true;
    },
    transfer(g) {
      g.drawImage(canvas, 0, canvas.height - lastH, lastW, lastH, 0, 0, lastW, lastH);
    },
    projection(x, y, z) {
      v.set(x, y, z).project(camera);
      return [(v.x * 0.5 + 0.5) * lastW, (0.5 - v.y * 0.5) * lastH];
    },
    scale() {
      return lastH / (2 * tan * distance);
    },
  };
}

const rgba = (c: Rgb, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const readGround = (el: Element) =>
  getComputedStyle(el).getPropertyValue("--terminal-bg").trim() || "#1b1a19";

export function startFace3B(
  canvas: HTMLCanvasElement,
  first: FaceStatus,
  seed: number,
): FaceEngine {
  const g = canvas.getContext("2d");
  if (!g) return { durum() {}, wait() {}, stop() {} };
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let status = first;
  let scene: Scene | null = null;
  let backup: FaceEngine | null = null;
  let done = false;
  let waiting = false;
  let release: (() => void) | null = null;
  let ground = readGround(canvas);

  let random = (seed * 9301 + 49297) % 233280;
  const rnd = () => (random = (random * 9301 + 49297) % 233280) / 233280;

  // Her poz alanı kendi yayında: hedefe hızla gider, taşmadan ~250 ms'de oturur (sönüm oranı ~0,8–0,85).
  const p0 = pose(first, 0, 99, seed, true);
  const springs = Object.fromEntries(
    POSE_FIELDS.map((k) => [
      k,
      k === "y" || k === "ez" ? new Spring(p0[k], 260, 27) : new Spring(p0[k], 240, 25),
    ]),
  ) as Record<(typeof POSE_FIELDS)[number], Spring>;
  const foot = [0, 1, 2, 3].map(() => new Spring(0, 420, 35));
  const enlarge = new Spring(1, 300, 26);
  // Göz biçimi (dikdörtgen/yay/çarpı) göz kapanırken değişir: açıklık 0'a iner, biçim döner, açılır.
  const openEye = new Spring(1, 520, 34);
  let shape: EyeShape = p0.eyeShape;
  let blinking = 0;
  const badge = new Spring(statusIcon(first) ? 1 : 0);
  const badgeHit = new Spring(0, 300, 28);
  let icon: Icon | null = statusIcon(first);
  let badgeTarget = icon ? 1 : 0;
  let color: Rgb = colorOf(first);
  // Gövde rengi: hâl değişince eski orandan yenisine GOVDE_SN içinde geçer.
  let bodyA: Ratio = bodyRatio(first);
  let bodyB: Ratio = bodyA;
  let transition = 1;
  let above = false;
  let t = rnd() * 10;
  let entry = t - 99;
  // Az önce bırakılan hâl ve o hâlin giriş anı: kısa süreli gidip gelmede giriş hareketi yeniden oynamaz.
  let released: FaceStatus | null = null;
  let releasedEntry = 0;
  // Henüz uygulanmamış yeni hâlin zamanlayıcısı.
  let pending = 0;
  let apply: (d: FaceStatus) => void = () => {};
  let releasing = -99;
  let previous = 0;
  let trim = t + 1 + rnd() * 4;
  let pikselW = 0;
  let pikselH = 0;
  let topInset = 0;

  const readMeasure = () => {
    const r = canvas.getBoundingClientRect();
    const d = Math.min(2, window.devicePixelRatio || 1);
    pikselW = Math.round(r.width * d);
    pikselH = Math.round(r.height * d);
    // Tuval kart başlığının arkasına uzanıyorsa rozet başlığın altında kalır (--yuz-ust-pay, px).
    topInset = (parseFloat(getComputedStyle(canvas).getPropertyValue("--yuz-ust-pay")) || 0) * d;
  };

  const instant: Pose = { ...p0, foot: [0, 0, 0, 0] };

  const advance = (dt: number) => {
    const h = pose(status, t, t - entry, seed, reducedMotion);
    // Göz kırpma: kapaklar kısa süre kapanır (kapalı gözlü hâllerde fark edilmez).
    let k = 0;
    if (!reducedMotion) {
      if (t > trim + 0.16) trim = t + 1.6 + rnd() * 4.2;
      if (t > trim) k = Math.sin(((t - trim) / 0.16) * Math.PI);
    }
    for (const a of POSE_FIELDS) {
      // Kırpma yayı beklemez; gerisi yayla akar. Tam tur dönüşte en kısa yoldan sarılır.
      if (a === "don") {
        const y = springs.don;
        const diff = h.don - y.x;
        if (Math.abs(diff) > Math.PI) y.x += Math.sign(diff) * Math.PI * 2;
      }
      instant[a] = reducedMotion ? h[a] : springs[a].step(h[a], dt);
    }
    if (reducedMotion) {
      shape = h.eyeShape;
      openEye.x = 1;
    } else {
      if (h.eyeShape !== shape && openEye.x < 0.2) shape = h.eyeShape;
      openEye.step(h.eyeShape === shape ? 1 : 0, dt);
    }
    blinking = k;
    for (let i = 0; i < 4; i++)
      instant.foot[i] = reducedMotion ? h.foot[i]! : foot[i]!.step(h.foot[i]!, dt);
    transition = reducedMotion ? 1 : Math.min(1, transition + dt / BODY_SECONDS);
    const targetColor = colorOf(status);
    const u = reducedMotion ? 1 : 1 - Math.exp(-dt * 10);
    color = [0, 1, 2].map((i) => color[i]! + (targetColor[i]! - color[i]!) * u) as Rgb;
    if (reducedMotion) {
      enlarge.x = above ? 1.03 : 1;
      badge.x = badgeTarget;
      badgeHit.x = 0;
    } else {
      enlarge.step(above ? 1.03 : 1, dt);
      badge.step(badgeTarget, dt);
      badgeHit.step(0, dt);
    }
  };

  const star = (x: number, y: number, r: number) => {
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const rr = i % 2 ? r * 0.36 : r;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  };

  const draw = () => {
    if (!scene) return;
    if (!pikselW) readMeasure();
    const W = Math.max(1, pikselW);
    const H = Math.max(1, pikselH);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (
      !scene.draw(W, H, {
        pose: instant,
        shape,
        openEye: Math.max(0, openEye.x) * (1 - blinking * 0.92),
        renk: color,
        buyut: enlarge.x,
        bodyA,
        bodyB,
        transition: transition * transition * (3 - 2 * transition),
        upper: topInset,
      })
    )
      return;
    g.clearRect(0, 0, W, H);
    const scale = scene.scale();
    // Yerde durum renginde ışık havuzu: karakter kartın zeminine bu ışıkla oturur.
    if (instant.isik > 0.01) {
      const [yx, yy] = scene.projection(0, 0, 0);
      const rx = scale * 1.25;
      const ry = rx * 0.24;
      g.save();
      g.translate(yx, yy);
      g.scale(1, ry / rx);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, rgba(color, 0.8 * instant.isik));
      gr.addColorStop(0.5, rgba(color, 0.3 * instant.isik));
      gr.addColorStop(1, rgba(color, 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, rx, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    scene.transfer(g);

    const bodyY = LEG - instant.comel * CROUCHING + instant.y;
    // Kıvılcımlar: başın sağ üstünde, ağır ağır parlayıp kısılan dört köşeli yıldızlar.
    if (instant.kivilcim > 0.02) {
      g.fillStyle = rgba([255, 244, 214], 1);
      const places: [number, number, number, number][] = [
        [0.52, 1.02, 0.085, 0],
        [0.76, 0.8, 0.055, 0.37],
        [-0.3, 1.1, 0.05, 0.68],
      ];
      for (const [x, y, r, phase] of places) {
        const par = reducedMotion
          ? 0.9
          : 0.8 + 0.2 * Math.sin((t / SPARK_SECONDS + phase) * Math.PI * 2);
        const [sx, sy] = scene.projection(x, bodyY + y, 0.3);
        g.globalAlpha = Math.min(1, instant.kivilcim) * (0.25 + 0.75 * par);
        star(sx, sy, scale * r * (0.7 + 0.3 * par));
      }
      g.globalAlpha = 1;
    }
    // Durum rozeti: başın sol üstünde, gövdeyle birlikte hareket eder.
    if (badge.x > 0.01 && icon) {
      const [bx, by] = scene.projection(-0.9, bodyY + 0.78 * instant.ez, 0.2);
      const rb =
        Math.max(7.5 * (W / Math.max(1, canvas.clientWidth)), scale * 0.15) *
        (0.6 + 0.4 * Math.min(1, badge.x)) *
        (1 + badgeHit.x * 0.12);
      g.save();
      // Küçük tuvalde (bekleme kartı) rozet kenardan taşmaz.
      const share = rb * 1.25;
      g.translate(Math.max(share + W * 0.1, bx), Math.max(share + topInset, by));
      g.globalAlpha = Math.min(1, badge.x);
      g.fillStyle = ground;
      g.beginPath();
      g.arc(0, 0, rb * 1.16, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = rgba(color, 1);
      g.beginPath();
      g.arc(0, 0, rb, 0, Math.PI * 2);
      g.fill();
      g.scale(rb * 0.84, rb * 0.84);
      drawIcon(g, icon, reducedMotion ? 0 : t * BADGE_SPEED, rb < 11 ? 1.25 : 1);
      g.restore();
    }
  };

  const step = (now: number) => {
    const dt = Math.min(0.05, previous ? (now - previous) / 1000 : 1 / 60);
    previous = now;
    // Uzun karede (sekme takılması) yaylar küçük adımlarla ilerler: tek büyük adım yayı sıçratır.
    for (let remaining = dt; remaining > 1e-6; remaining -= SPRING_STEP) {
      const a = Math.min(remaining, SPRING_STEP);
      t += a;
      advance(a);
    }
    draw();
  };
  const singleFrame = () => {
    advance(0);
    draw();
  };
  const loop = () => {
    if (release || waiting || reducedMotion || !scene) return;
    previous = 0;
    release = subscribeToFrame(step);
  };

  const observer = new ResizeObserver(() => {
    readMeasure();
    if (reducedMotion || waiting) singleFrame();
  });
  observer.observe(canvas);
  const watchTheme = new MutationObserver(() => {
    ground = readGround(canvas);
    if (reducedMotion || waiting) singleFrame();
  });
  watchTheme.observe(document.documentElement, { attributes: true });
  const card = canvas.closest(".group") ?? canvas;
  const over = (e: Event) => {
    above = e.type === "pointerenter";
    if (reducedMotion || waiting) singleFrame();
  };
  card.addEventListener("pointerenter", over);
  card.addEventListener("pointerleave", over);

  void getScene().then((s) => {
    if (done) return;
    if (!s) {
      // WebGL yok ya da dosyalar gelmedi: eski 2B yüz devralır.
      backup = startFace(canvas, status, seed);
      if (waiting) backup.wait(true);
      return;
    }
    scene = s;
    canvas.dataset.yuz3b = "1";
    singleFrame();
    loop();
  });

  apply = (d) => {
    // Az önce bırakılan hâle kısa sürede dönülürse giriş hareketi (sıçrama, sarsılma) yeniden oynamaz.
    const returning = d === released && t - releasing < RETURN_SECONDS;
    const thatEntry = releasedEntry;
    released = status;
    releasedEntry = entry;
    releasing = t;
    status = d;
    entry = returning ? thatEntry : t;
    const ratio = bodyRatio(d);
    if (ratio.some((x, i) => x !== bodyB[i])) {
      // Geçiş yarıdayken yeni hâl gelirse baskın olan renkten devam eder.
      if (transition > 0.5) bodyA = bodyB;
      bodyB = ratio;
      transition = 0;
    }
    const newValue = statusIcon(d);
    if (newValue && icon && newValue !== icon) badgeHit.v += 3;
    // Rozet sönerken eski simge görünür kalır.
    if (newValue) icon = newValue;
    badgeTarget = newValue ? 1 : 0;
  };

  return {
    durum(d) {
      if (backup) return backup.durum(d);
      // Yeni hâl ANLIK_SN boyunca kalırsa uygulanır: bir an değişip geri dönen hâl (ör. yeniden
      // bağlanma denemesi) karakteri oynatmaz; az hareket tercihinde de poz zıplamaz.
      window.clearTimeout(pending);
      pending = 0;
      if (d === status) return;
      pending = window.setTimeout(() => {
        pending = 0;
        apply(d);
        if (!release) singleFrame();
      }, INSTANT_SECONDS * 1000);
    },
    wait(b) {
      if (backup) return backup.wait(b);
      waiting = b;
      if (b) {
        release?.();
        release = null;
      } else loop();
    },
    stop() {
      done = true;
      window.clearTimeout(pending);
      backup?.stop();
      release?.();
      release = null;
      observer.disconnect();
      watchTheme.disconnect();
      card.removeEventListener("pointerenter", over);
      card.removeEventListener("pointerleave", over);
    },
  };
}
