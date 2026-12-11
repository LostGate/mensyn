// Komut adları: İngilizce adlar ve eski Türkçe adlar (onay #175, terim sözlüğü v1). Düz JS: nazik,
// belge, yazıcı gibi TS içe aktaramayan paketler de kullanır.
// Geçiş düzeni: komutların içi Türkçe adlarla çalışmaya devam eder; yeni ad bir takma addır.
// `komutArgv` İngilizce alt komut, bayrak ve değerleri iç (eski) adlara çevirir; eski adlar olduğu gibi
// geçer. Böylece `work land` ile `calisma teslim` aynı kod yolundan geçer ve aynı sonucu verir.

/**
 * @typedef {{
 *   yeni: string,
 *   alt?: Record<string, string>,
 *   alt2?: Record<string, Record<string, string>>,
 *   bayrak?: Record<string, string>,
 *   bayrakDegeri?: Record<string, Record<string, string>>,
 *   konumDegeri?: Record<string, Record<string, string>>,
 *   rolBayraklari?: string[],
 *   rolKonumu?: string[],
 * }} KomutTanimi
 * alt: yeni alt komut → eski · alt2: eski alt komut → (yeni ikinci sözcük → eski) · bayrak: yeni → eski
 * bayrakDegeri: eski bayrak → (yeni değer → eski) · konumDegeri: eski alt komut → (yeni değer → eski),
 * alt komuttan sonraki konumsal sözcüklere uygulanır · rolBayraklari: değeri rol adı olan eski bayraklar
 * (agent-3 → calisan3) · rolKonumu: ilk konumsal sözcüğü rol adı olan eski alt komutlar.
 */

const HELP = { help: "yardim" };
const ROLE = { "--role": "--rol" };
const ALL = { "--all": "--hepsi" };

/** Eski komut adı → tanım. Sırası eşleme tablosunun sırasıdır. @type {Record<string, KomutTanimi>} */
export const COMMANDS = {
  calisma: {
    yeni: "work",
    alt: {
      open: "ac",
      scopes: "alanlar",
      land: "teslim",
      status: "durum",
      close: "kapat",
      prune: "supur",
    },
    bayrak: {
      "--scope": "--alan",
      "--no-install": "--kurulum-yok",
      "--skip-checks": "--kontrol-yok",
      "--approved": "--onayli",
      "--branch": "--dal",
      "--force": "--zorla",
      "--dry-run": "--kuru",
      ...ALL,
      ...ROLE,
    },
    rolBayraklari: ["--rol"],
  },
  is: {
    yeni: "task",
    alt: {
      submit: "teslim",
      progress: "ara",
      ask: "soru",
      approve: "onay",
      close: "kapat",
      status: "durum",
    },
    bayrak: { "--id": "--no", "--file": "--dosya", "--step": "--adim", ...ALL, ...ROLE },
    rolBayraklari: ["--rol"],
  },
  onay: {
    yeni: "approval",
    alt: {
      open: "ac",
      list: "liste",
      read: "oku",
      show: "goster",
      approve: "onayla",
      "request-changes": "duzelt",
      reject: "reddet",
      merge: "birlestir",
      close: "kapat",
      ...HELP,
    },
    bayrak: {
      "--title": "--baslik",
      "--summary": "--ozet",
      "--preview": "--onizleme",
      "--before": "--once",
      "--image": "--gorsel",
      "--details": "--teknik",
      "--rationale": "--gerekce",
      "--alternative": "--alternatif",
      "--action": "--eylem",
      "--publish-command": "--yayin-komutu",
      "--project": "--proje",
      "--card": "--kart",
      "--note": "--not",
      "--branch": "--dal",
      ...ALL,
      ...ROLE,
    },
    bayrakDegeri: { "--eylem": { merge: "birlestir", publish: "yayinla", fyi: "bilgi" } },
    rolBayraklari: ["--rol"],
  },
  ekip: {
    yeni: "team",
    alt: { status: "durum", reset: "sifirla", shutdown: "kapanis", answer: "cevapla" },
    bayrak: { "--wait": "--bekle" },
    konumDegeri: { sifirla: { all: "hepsi" } },
    rolKonumu: ["sifirla", "cevapla"],
  },
  kuyruk: {
    yeni: "queue",
    alt: {
      add: "ekle",
      list: "liste",
      done: "bitti",
      block: "takildi",
      "request-approval": "onay",
      cancel: "iptal",
      auto: "otomatik",
      ...HELP,
    },
    alt2: { otomatik: { on: "ac", off: "kapat" } },
    bayrak: { "--project": "--proje", ...ALL },
  },
  yapilacak: {
    yeni: "todo",
    alt: {
      add: "ekle",
      list: "liste",
      move: "tasi",
      done: "bitti",
      edit: "duzelt",
      delete: "sil",
      ...HELP,
    },
    bayrak: {
      "--project": "--proje",
      "--note": "--not",
      "--due": "--tarih",
      "--column": "--sutun",
      "--position": "--sira",
      "--title": "--baslik",
      ...ALL,
    },
    bayrakDegeri: {
      "--sutun": {
        todo: "yapilacak",
        "in-progress": "suruyor",
        waiting: "bekliyor",
        done: "yapildi",
      },
    },
    konumDegeri: {
      tasi: { todo: "yapilacak", "in-progress": "suruyor", waiting: "bekliyor", done: "yapildi" },
    },
  },
  yol: {
    yeni: "roadmap",
    alt: {
      show: "goster",
      item: "madde",
      phase: "asama",
      block: "takildi",
      decision: "karar",
      close: "kapat",
      ...HELP,
    },
    bayrak: { "--phase": "--asama", "--task": "--is" },
    konumDegeri: {
      madde: { done: "bitti", undo: "geri" },
      asama: { start: "basla", hold: "beklet", finish: "bitir" },
    },
  },
  proje: {
    yeni: "project",
    alt: { remove: "kaldir", rename: "ad", add: "ekle" },
  },
  nazik: {
    yeni: "throttle",
    alt: {
      run: "calistir",
      jobs: "isler",
      status: "durum",
      wait: "bekle",
      stop: "durdur",
      focus: "odak",
      ...HELP,
    },
    alt2: { odak: { on: "ac", off: "kapat" } },
    bayrak: {
      "--idle-min": "--bos-dk",
      "--priority": "--oncelik",
      "--user": "--kullanici",
      "--deadline": "--son-an",
      "--label": "--etiket",
      "--detached": "--bagimsiz",
      "--exits": "--kapanir",
    },
  },
  beyin: {
    yeni: "knowledge",
    alt: { setup: "kur", save: "kaydet", status: "durum", search: "ara" },
    bayrak: {
      "--refresh-rules": "--kurallari-yenile",
      "--project": "--proje",
      "--days": "--gun",
      ...ROLE,
    },
    rolBayraklari: ["--rol"],
  },
  referans: {
    yeni: "reference",
    alt: { search: "bul", bar: "cita", tags: "etiketler" },
  },
  video: {
    yeni: "video",
    alt: { suggest: "sec", check: "kontrol", types: "turler" },
    bayrak: {
      "--type": "--tur",
      "--source": "--kaynak",
      "--output": "--cikti",
      "--subtitles": "--altyazi",
      "--exclude": "--haric",
    },
  },
  belge: {
    yeni: "doc",
    alt: {
      screenshot: "ekran",
      preview: "onizleme",
      info: "bilgi",
      contrast: "kontrast",
      text: "metin",
    },
    alt2: { metin: { lint: "denetle", compare: "karsilastir" } },
    bayrak: {
      "--landscape": "--yatay",
      "--theme": "--tema",
      "--width": "--genislik",
      "--height": "--yukseklik",
      "--single-screen": "--tek-ekran",
    },
    bayrakDegeri: { "--tema": { light: "acik", dark: "koyu" } },
  },
  cad: {
    yeni: "cad",
    alt: { run: "calistir", preview: "onizleme", info: "bilgi" },
  },
  eda: {
    yeni: "eda",
    alt: { info: "bilgi", fab: "uretim", render: "gorsel", run: "calistir" },
  },
  yazici: {
    yeni: "printer",
    alt: { status: "durum", files: "dosyalar", last: "son", slice: "dilimle", send: "gonder" },
    bayrak: {
      "--download": "--indir",
      "--output": "--cikti",
      "--machine": "--makine",
      "--process": "--islem",
      "--plate": "--plaka",
      "--no-ams": "--ams-yok",
      "--confirm": "--onayla",
    },
  },
};

/** Eski ve yeni bütün komut adları → eski (iç) ad. */
export const COMMAND_NAMES = Object.freeze(
  Object.fromEntries(
    Object.entries(COMMANDS).flatMap(([old, t]) => [
      [old, old],
      [t.yeni, old],
    ]),
  ),
);

/** Komut adının eski (iç) karşılığı; tanınmıyorsa null. @param {string} ad */
export function oldCommandName(name) {
  return Object.hasOwn(COMMAND_NAMES, name) ? COMMAND_NAMES[name] : null;
}

/** Rol adı: `agent-3` → `calisan3`; eski ad ve diğerleri olduğu gibi. @param {string} ad */
export function roleResolve(name) {
  const m = /^agent-(\d{1,2})$/i.exec(String(name ?? "").trim());
  return m ? `calisan${Number(m[1])}` : name;
}

/** Rol adının yeni karşılığı: `calisan3` → `agent-3`. @param {string} ad */
export function newRoleName(name) {
  const m = /^calisan(\d{1,2})$/i.exec(String(name ?? "").trim());
  return m ? `agent-${Number(m[1])}` : name;
}

/** `--ad=değer` biçimini ayırır. @param {string} t */
const flagSplit = (t) => {
  const i = t.indexOf("=");
  return i > 2 ? [t.slice(0, i), t.slice(i + 1)] : [t, null];
};

/**
 * Komut argümanlarını iç (eski) adlara çevirir: alt komut, ikinci sözcük, bayrak adı, bayrak değeri,
 * konumsal değer ve rol adı. Eski adlar olduğu gibi geçer; tek başına `--` sonrası dokunulmaz
 * (`throttle run -- npm test`). Komut tanınmıyorsa argv aynen döner.
 * @param {string} komut eski ya da yeni komut adı
 * @param {readonly string[]} argv
 * @returns {string[]}
 */
export function commandArgv(command, argv) {
  const old = oldCommandName(command);
  const t = old ? COMMANDS[old] : null;
  const out = [...argv];
  if (!t) return out;
  const flag = t.bayrak ?? {};
  /** @type {string | null} */
  let low = null;
  let location = 0;
  for (let i = 0; i < out.length; i++) {
    const a = out[i];
    if (a === "--") break;
    if (a.startsWith("--")) {
      const [name, value] = flagSplit(a);
      const inner = Object.hasOwn(flag, name) ? flag[name] : name;
      const valueConvert = (/** @type {string} */ v) => {
        const m = t.bayrakDegeri?.[inner];
        const d = m && Object.hasOwn(m, v) ? m[v] : v;
        return t.rolBayraklari?.includes(inner) ? roleResolve(d) : d;
      };
      if (value !== null) out[i] = `${inner}=${valueConvert(value)}`;
      else {
        out[i] = inner;
        const next = out[i + 1];
        const valued = t.bayrakDegeri?.[inner] || t.rolBayraklari?.includes(inner);
        if (valued && next !== undefined && !next.startsWith("--")) out[++i] = valueConvert(next);
      }
      continue;
    }
    if (location === 0) {
      low = t.alt && Object.hasOwn(t.alt, a) ? t.alt[a] : a;
      out[i] = low;
    } else if (location === 1 && low && t.alt2?.[low] && Object.hasOwn(t.alt2[low], a)) {
      out[i] = t.alt2[low][a];
    } else if (low) {
      const m = t.konumDegeri?.[low];
      if (m && Object.hasOwn(m, a)) out[i] = m[a];
      else if (location === 1 && t.rolKonumu?.includes(low)) out[i] = roleResolve(a);
    }
    location++;
  }
  return out;
}

/** Düzenli ifade kaçışı. @param {string} s */
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Komut + alt komut için düzenli ifade parçası (eski ve yeni adlar): `komutDeseni("calisma", "teslim")`
 * → `(?:calisma|work)\s+(?:teslim|land)`. Alt komut verilmezse yalnız komut adları.
 * @param {string} eski eski komut adı
 * @param {string} [altEski] eski alt komut adı
 */
export function commandPattern(old, oldSubcommand) {
  const t = COMMANDS[old];
  if (!t) throw new Error(`Bilinmeyen komut: ${old}`);
  const names = [...new Set([old, t.yeni])].map(escapeRegex).join("|");
  if (!oldSubcommand) return `(?:${names})`;
  const subs = [
    oldSubcommand,
    ...Object.entries(t.alt ?? {})
      .filter(([, v]) => v === oldSubcommand)
      .map(([k]) => k),
  ];
  return `(?:${names})\\s+(?:${[...new Set(subs)].map(escapeRegex).join("|")})`;
}

/** Bin sarmalayıcısı olan yeni adlar (eskiyle aynı olanlar hariç): eski → yeni. */
export const NEW_COMMAND_NAMES = Object.freeze(
  Object.fromEntries(
    Object.entries(COMMANDS)
      .filter(([old, t]) => old !== t.yeni)
      .map(([old, t]) => [old, t.yeni]),
  ),
);
