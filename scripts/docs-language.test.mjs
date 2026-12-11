// Docs and the root README are in English (language migration, approval #175). This test fails if Turkish
// prose, an old Turkish command or folder name, or a broken internal link shows up in them again.
// Turkish is allowed only inside code (inline `code` in Markdown, <code> in HTML): identifiers such as
// `metinler.ts` and quoted speech samples stay as they are.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COMMANDS } from "../packages/shared/src/komut-adlari.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TEXT = /\.(md|html|py|txt)$/i;

/** @param {string} klasor @returns {string[]} */
function files(folder) {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return files(path);
    return TEXT.test(name) ? [path] : [];
  });
}

const BELGELER = [join(root, "README.md"), ...files(join(root, "docs"))];
const rel = (/** @type {string} */ y) => relative(root, y).replaceAll("\\", "/");

// Proper names that happen to contain Turkish letters (ElevenLabs voice names).
const SPECIAL_NAMES = ["Gökdemir", "Oğuzhan"];

/** Prose to check: inline code (Markdown) and code/style/script blocks (HTML) are removed. */
function plainText(/** @type {string} */ path, /** @type {string} */ s) {
  if (/\.html$/i.test(path))
    s = s
      .replace(/<(style|script|code)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--|-->/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&[a-z]+;|&#\d+;/gi, " ");
  else if (/\.md$/i.test(path)) s = s.replace(/`[^`\n]*`/g, " ");
  for (const name of SPECIAL_NAMES) s = s.replaceAll(name, " ");
  return s;
}

const TURKISH_LETTER = /[çğıöşüÇĞİÖŞÜ]/;
const TURKISH_WORD =
  /(?<![\p{L}\p{N}_-])(ve|bir|için|ile|değil|olarak|gibi|daha|veya|yani|ancak|şimdi|sonra|kadar|göre|yok|olan|oldu|gerekir|yapılır|ise)(?![\p{L}\p{N}_-])/iu;

/** Lines with Turkish prose: `file:line: text`. */
function turkishLines(/** @type {string} */ path) {
  return plainText(path, readFileSync(path, "utf8"))
    .split("\n")
    .map((line, i) => ({ satir: line, no: i + 1 }))
    .filter(({ satir: line }) => TURKISH_LETTER.test(line) || TURKISH_WORD.test(line))
    .map(({ satir: line, no }) => `${rel(path)}:${no}: ${line.trim().slice(0, 120)}`);
}

// Old command + subcommand (`calisma teslim`, `nazik calistir`, `belge pdf` …) and old commands written alone
// as code (`nazik`). Commands whose name did not change (cad, eda, video) are checked by their old
// subcommands. An old command name followed by a word counts only when the word is one of its subcommands,
// so English prose like "this is enabled" does not.
const kac = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const subNames = (/** @type {string} */ old) => {
  const alt = COMMANDS[old].alt ?? {};
  return [
    ...new Set([...Object.keys(alt), ...Object.values(alt), "pdf", "office-pdf", "help", "yardim"]),
  ];
};
/** Eski komut adı aynı zamanda İngilizce sözcük olanlar (düz metinde aranmaz). */
const ENGLISH_WORDS = new Set(["is"]);
const OLD_COMMAND_PATTERNS = Object.entries(COMMANDS).flatMap(([old, t]) => {
  const desenler = [];
  if (old !== t.yeni) {
    const subs = subNames(old).map(kac).join("|");
    if (ENGLISH_WORDS.has(old)) {
      // "is" İngilizcede sıradan sözcük ("the depth is close"): eski `is` + Türkçe alt komut her yerde,
      // `is` + İngilizce alt komut yalnız kod bağlamında (ters tırnaktan hemen sonra ya da satır başı).
      const inner = new Set(Object.values(t.alt ?? {}));
      const tr = subNames(old).filter((n) => inner.has(n));
      if (tr.length)
        desenler.push(
          new RegExp(`(?<![\\w-])${kac(old)}\\s+(?:${tr.map(kac).join("|")})(?![\\w-])`, "g"),
        );
      desenler.push(new RegExp(`(?:(?<=\`)|(?<=^\\s*))${kac(old)}\\s+(?:${subs})(?![\\w-])`, "g"));
    } else desenler.push(new RegExp(`(?<![\\w-])${kac(old)}\\s+(?:${subs})(?![\\w-])`, "g"));
    desenler.push(new RegExp(`\`${kac(old)}\``, "g"));
  }
  const oldSubs = Object.entries(t.alt ?? {})
    .filter(([newValue, inner]) => newValue !== inner)
    .map(([, inner]) => kac(inner));
  if (oldSubs.length)
    desenler.push(
      new RegExp(`(?<![\\w-])${kac(t.yeni)}\\s+(?:${oldSubs.join("|")})(?![\\w-])`, "g"),
    );
  return desenler;
});
const oldCommands = (/** @type {string} */ line) =>
  OLD_COMMAND_PATTERNS.flatMap((d) => [...line.matchAll(d)].map((m) => m[0]));

// Old folder names as path segments (veri\, .hafiza\, C:\Workspace\sistem …) and old role codes.
const OLD_FOLDER = [
  /(?<![\w.-])(?:veri|araclar|\.calisma|\.hafiza|beyin|gecici|ciktilar|teslim)[\\/]/g,
  /Workspace[\\/](?:sistem|projeler|depo|merkez)(?![\w-])/gi,
  /(?<![\w-])calisan[1-6](?![\w-])/g,
  /(?<![\w-])koordinator-</g,
];
const oldFolders = (/** @type {string} */ line) =>
  OLD_FOLDER.flatMap((d) => [...line.matchAll(d)].map((m) => m[0]));

function oldNames(/** @type {string} */ path) {
  return readFileSync(path, "utf8")
    .split("\n")
    .flatMap((line, i) =>
      [...oldCommands(line), ...oldFolders(line)].map((m) => `${rel(path)}:${i + 1}: ${m}`),
    );
}

// Internal links: Markdown links and HTML src/href must point to a file; in the README, `docs/...` paths
// in code spans too. (Python sources only build HTML, so their href templates are skipped.)
function brokenLinks(/** @type {string} */ path) {
  const s = readFileSync(path, "utf8");
  const targets = [
    ...[...s.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => ({ h: m[1], taban: dirname(path) })),
    ...(/\.py$/i.test(path) ? [] : [...s.matchAll(/\b(?:src|href)="([^"]+)"/g)]).map((m) => ({
      h: m[1],
      taban: dirname(path),
    })),
    ...(rel(path) === "README.md" ? [...s.matchAll(/`(docs\/[^`\s]+)`/g)] : []).map((m) => ({
      h: m[1],
      taban: root,
    })),
  ];
  return targets
    .filter(({ h }) => !/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(h) && !/[*{<]/.test(h))
    .filter(({ h, taban: base }) => !existsSync(resolve(base, decodeURIComponent(h.split("#")[0]))))
    .map(({ h }) => `${rel(path)}: ${h}`);
}

describe("docs and README are in English", () => {
  it("finds the documents", () => {
    // Açık kaynak kopyasında docs/ yalnız genel belgeleri taşır (README + usage, architecture, ci, decisions).
    expect(BELGELER.length).toBeGreaterThanOrEqual(5);
    expect(BELGELER.map(rel)).toContain("docs/decisions.md");
  });

  it("contain no Turkish prose (outside code)", () => {
    expect(BELGELER.flatMap(turkishLines)).toEqual([]);
  });

  it("use the new command and folder names", () => {
    expect(BELGELER.flatMap(oldNames)).toEqual([]);
  });

  it("have no broken internal links", () => {
    expect(BELGELER.flatMap(brokenLinks)).toEqual([]);
  });

  it("the checks catch what they should (self-check)", () => {
    const turkish = (/** @type {string} */ s) => {
      const d = plainText("a.md", s);
      return TURKISH_LETTER.test(d) || TURKISH_WORD.test(d);
    };
    expect(turkish("Görev bitti")).toBe(true);
    expect(turkish("plan ve test")).toBe(true);
    expect(turkish("a sample `kapanmadı` in code")).toBe(false);
    expect(turkish("this is a file with names")).toBe(false);
    expect(TURKISH_LETTER.test(plainText("a.html", "<p class='x'>Merhaba dünya</p>"))).toBe(true);
    expect(TURKISH_LETTER.test(plainText("a.html", "<p>Hi <code>dünya</code></p>"))).toBe(false);

    const old = (/** @type {string} */ s) => oldCommands(s).length > 0;
    expect(old("run `calisma teslim` when done")).toBe(true);
    expect(old("then `nazik calistir -- npm test`")).toBe(true);
    expect(old("the `nazik` wrapper")).toBe(true);
    expect(old("`work ac` mixes names")).toBe(true);
    expect(old("this is enabled; is teslim is old")).toBe(true);
    expect(old("use `work land` and `throttle run -- npm test`")).toBe(false);
    expect(old("this is enabled and the onay is pending")).toBe(false);
    // "is close" düz metinde İngilizcedir; kodda eski komuttur
    expect(old("The depth is close to JARVIS")).toBe(false);
    expect(old('run `is close 3 "done"`')).toBe(true);
    expect(oldFolders("C:\\Workspace\\veri\\logs")).toEqual(["veri\\"]);
    expect(oldFolders("C:\\Workspace\\sistem and calisan3")).toEqual([
      "Workspace\\sistem",
      "calisan3",
    ]);
    expect(oldFolders("C:\\Workspace\\data\\logs and agent-3")).toEqual([]);
  });
});
