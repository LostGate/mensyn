// Kullanım (TypeScript Language Service ile güvenli yeniden adlandırma):
//   node scripts/rename-symbols.mjs --map map.json --scope packages/shared/src [--scope ...] [--words words.json]
//        [--project apps/web/tsconfig.json ...] [--dry-run]
// map.json: { "symbols": { "oldName": "newName" }, "files": { "eski/yol.ts": "yeni/yol.ts" }, "keepMembers": ["ad"] }
//   keepMembers: bu adlı üye (özellik/metot/enum üyesi) bildirimleri değişmez, aynı adlı yereller çevrilir.
// words.json: { "ozet": "summary" } -> camelCase/PascalCase/SCREAMING_CASE bileşik adlar kelime kelime çevrilir.
// Yalnızca --scope içindeki bildirimler yeniden adlandırılır; başvurular tüm repoda güncellenir.
// Dize/yorum/JSX metni değişmez; ad çakışması varsa hiçbir şey yazılmadan çıkış kodu 1 döner.
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".next-b",
  "dist",
  "build",
  ".git",
  "coverage",
  "teslim",
]);
const SRC_RE = /\.(?:[cm]?[jt]s|tsx|jsx)$/;

const norm = (p) => p.replace(/\\/g, "/");
// Yol başına bir kez: realpath, Language Service'in her çağrısında diske gidiyordu; yavaş diskte
// küçük kapsam bile dakikalarca sürüyordu (2026-12-04). Araç çalışırken yollar değişmez (taşıma en sonda).
const realCache = new Map();
const real = (p) => {
  let r = realCache.get(p);
  if (r !== undefined) return r;
  try {
    r = norm(fs.realpathSync(p));
  } catch {
    r = norm(path.resolve(p));
  }
  realCache.set(p, r);
  return r;
};
const memo = (fn) => {
  const c = new Map();
  return (p) => {
    let v = c.get(p);
    if (v === undefined) c.set(p, (v = fn(p)));
    return v;
  };
};
const keyOf = (p) => real(p).toLowerCase();

// ---- Kelime bölme / çeviri -------------------------------------------------
const TOKEN_RE = /\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\d+/gu;
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);

export function translateIdentifier(name, dict) {
  const m = /^(_*)(.*?)(_*)$/.exec(name);
  const [, pre, core, post] = m;
  if (!core) return name;
  let changed = false;
  const segs = core.split("_").map((seg) => {
    if (!seg) return seg;
    const toks = seg.match(TOKEN_RE) ?? [];
    if (toks.join("") !== seg) return seg;
    return toks
      .map((tok) => {
        const hit = dict[tok.toLowerCase()];
        if (hit === undefined) return tok;
        const parts = String(hit)
          .split(/[\s_-]+/)
          .filter(Boolean);
        if (!parts.length) return tok;
        changed = true;
        const upper = tok.length > 1 && tok === tok.toUpperCase() && tok !== tok.toLowerCase();
        const capital = tok[0] !== tok[0].toLowerCase();
        return parts
          .map((p, i) => {
            if (upper) return p.toUpperCase();
            if (capital || i > 0) return cap(p);
            return p;
          })
          .join("");
      })
      .join("");
  });
  if (!changed) return name;
  let out = pre + segs.join("_") + post;
  // yeni -> new, donus -> return: ayrılmış sözcük ad olamaz
  if (RESERVED.has(out)) out += "Value";
  return /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(out) ? out : name;
}

const RESERVED = new Set(
  (
    "break case catch class const continue debugger default delete do else enum export extends false finally for " +
    "function if import in instanceof new null return super switch this throw true try typeof var void while with " +
    "yield let static implements interface package private protected public await arguments eval undefined"
  ).split(" "),
);

// ---- Proje keşfi -----------------------------------------------------------
function walkSources(dir, out = []) {
  let ents;
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of ents) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith("."))
        walkSources(path.join(dir, e.name), out);
    } else if (SRC_RE.test(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
}

function discoverProjects(ts, root, explicit) {
  const projects = [];
  const baseOpts = (() => {
    const p = path.join(root, "tsconfig.base.json");
    if (!fs.existsSync(p)) return {};
    const cfg = ts.readConfigFile(p, ts.sys.readFile);
    return ts.parseJsonConfigFileContent(cfg.config, ts.sys, root).options;
  })();
  const fix = (o) => ({
    ...o,
    allowJs: true,
    checkJs: false,
    noEmit: true,
    skipLibCheck: true,
    composite: false,
    incremental: false,
    tsBuildInfoFile: undefined,
    declaration: false,
    declarationMap: false,
  });
  const addConfig = (file) => {
    const cfg = ts.readConfigFile(file, ts.sys.readFile);
    if (cfg.error) return;
    const parsed = ts.parseJsonConfigFileContent(
      cfg.config,
      ts.sys,
      path.dirname(file),
      { allowJs: true },
      file,
    );
    // TS, aynı adlı .d.mts varken .mjs'i programa almaz; uygulama da çevrilsin diye ekle
    const files = [...parsed.fileNames];
    for (const f of parsed.fileNames) {
      const m = /^(.*)\.d\.(m|c)ts$/.exec(f);
      const js = m && `${m[1]}.${m[2]}js`;
      if (js && fs.existsSync(js) && !files.includes(js)) files.push(js);
    }
    projects.push({ name: norm(path.relative(root, file)), options: fix(parsed.options), files });
  };
  const covered = new Set();
  if (explicit?.length) {
    for (const p of explicit) addConfig(path.resolve(root, p));
  } else {
    const cands = [path.join(root, "tsconfig.json")];
    const orphanDirs = ["scripts", "tools"].map((d) => path.join(root, d));
    for (const group of ["apps", "packages"]) {
      const gdir = path.join(root, group);
      if (!fs.existsSync(gdir)) continue;
      for (const e of fs.readdirSync(gdir, { withFileTypes: true })) {
        if (!e.isDirectory()) continue;
        const d = path.join(gdir, e.name);
        const cfg = path.join(d, "tsconfig.json");
        if (fs.existsSync(cfg)) cands.push(cfg);
        else orphanDirs.push(d);
      }
    }
    for (const c of cands) if (fs.existsSync(c)) addConfig(c);
    for (const p of projects) for (const f of p.files) covered.add(keyOf(f));
    // tsconfig'i olmayan klasörler (ör. apps/desktop) ve scripts: tek tek "çıkarımlı" projeler.
    const rootFiles = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isFile() && SRC_RE.test(e.name))
      .map((e) => path.join(root, e.name));
    for (const d of orphanDirs) {
      if (!fs.existsSync(d)) continue;
      let files = walkSources(d);
      if (d.endsWith(`${path.sep}scripts`)) files = files.concat(rootFiles);
      files = files.filter((f) => !covered.has(keyOf(f)));
      if (files.length)
        projects.push({
          name: `(inferred) ${norm(path.relative(root, d))}`,
          options: fix(baseOpts),
          files,
        });
    }
  }
  return projects;
}

// ---- Language service sarmalayıcı -----------------------------------------
function createHost(ts, root) {
  const fileExists = memo((f) => ts.sys.fileExists(f));
  const directoryExists = memo((d) => ts.sys.directoryExists(d));
  const getDirectories = memo((d) => ts.sys.getDirectories(d));
  const realpath = memo((p) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return p;
    }
  });
  const overlay = new Map(); // keyOf -> text
  const versions = new Map();
  let projectVersion = 0;
  const readText = (f) => {
    const k = keyOf(f);
    if (overlay.has(k)) return overlay.get(k);
    return ts.sys.readFile(f);
  };
  return {
    overlay,
    setText(f, text) {
      const k = keyOf(f);
      overlay.set(k, text);
      versions.set(k, (versions.get(k) ?? 0) + 1);
      projectVersion++;
    },
    readText,
    makeService(project) {
      const host = {
        getProjectVersion: () => String(projectVersion),
        getScriptFileNames: () => project.files,
        getScriptVersion: (f) => String(versions.get(keyOf(f)) ?? 0),
        getScriptSnapshot: (f) => {
          const t = readText(f);
          return t === undefined ? undefined : ts.ScriptSnapshot.fromString(t);
        },
        getCurrentDirectory: () => root,
        getCompilationSettings: () => project.options,
        getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
        fileExists: (f) => overlay.has(keyOf(f)) || fileExists(f),
        readFile: readText,
        readDirectory: ts.sys.readDirectory,
        directoryExists,
        getDirectories,
        realpath,
        useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
      };
      return ts.createLanguageService(
        host,
        ts.createDocumentRegistry(ts.sys.useCaseSensitiveFileNames, root),
      );
    },
  };
}

const DECL_KINDS = [
  "VariableDeclaration",
  "Parameter",
  "BindingElement",
  "FunctionDeclaration",
  "FunctionExpression",
  "ClassDeclaration",
  "ClassExpression",
  "InterfaceDeclaration",
  "TypeAliasDeclaration",
  "EnumDeclaration",
  "EnumMember",
  "PropertySignature",
  "PropertyDeclaration",
  "MethodSignature",
  "MethodDeclaration",
  "GetAccessor",
  "SetAccessor",
  "PropertyAssignment",
  "TypeParameter",
  "ModuleDeclaration",
];
const MEMBER_KINDS = new Set([
  "EnumMember",
  "PropertySignature",
  "PropertyDeclaration",
  "MethodSignature",
  "MethodDeclaration",
  "GetAccessor",
  "SetAccessor",
  "PropertyAssignment",
]);

function applyEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (cur.start + cur.length > prev.start)
      throw new Error(`Çakışan düzenlemeler: ${cur.start}/${prev.start}`);
  }
  let out = text;
  for (const e of sorted) out = out.slice(0, e.start) + e.newText + out.slice(e.start + e.length);
  return out;
}

const lineOf = (text, pos) => {
  let n = 1;
  for (let i = 0; i < pos && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

// ---- Ana işlev --------------------------------------------------------------
export async function renameSymbols(opts) {
  const root = path.resolve(opts.root ?? process.cwd());
  const log = opts.log ?? (() => {});
  // typescript önce hedef kökten; orada kurulu değilse (geçici test kökü, junction'lı kopya) bu betiğin deposundan.
  let ts;
  try {
    ts = createRequire(path.join(root, "package.json"))("typescript");
  } catch {
    ts = createRequire(import.meta.url)("typescript");
  }
  const symbols = opts.map?.symbols ?? {};
  const fileMap = { ...(opts.map?.files ?? {}) };
  const dict = Object.fromEntries(
    Object.entries(opts.words ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
  );
  const hasWords = Object.keys(dict).length > 0;
  // keepMembers: kablo adları (API JSON alanı, olay, veri dosyası alanı, DB sütunu). Bu adlı üye bildirimleri
  // atlanır; aynı adlı yerel değişken ve parametreler çevrilir ({ ad } kısaltması { ad: name } olur).
  const keepMembers = new Set(opts.map?.keepMembers ?? []);
  const scopes = (opts.scope ?? []).map((s) => keyOf(path.resolve(root, s)) + "/");
  const rootKey = keyOf(root) + "/";
  const inScope = (f) => {
    const k = keyOf(f) + "/";
    return scopes.some((s) => k.startsWith(s) || k === s);
  };
  const isRepoFile = (f) => keyOf(f).startsWith(rootKey) && !keyOf(f).includes("/node_modules/");

  const result = {
    symbolsRenamed: 0,
    referencesChanged: 0,
    filesRenamed: [],
    warnings: [],
    errors: [],
    changes: new Map(),
  };
  const warn = (m) => result.warnings.push(m);

  const projects = discoverProjects(ts, root, opts.projects);
  const H = createHost(ts, root);
  const services = projects.map((p) => ({ project: p, ls: H.makeService(p) }));
  const rel = (f) => norm(path.relative(root, f));

  const newNameFor = (old) => {
    if (Object.hasOwn(symbols, old)) return symbols[old];
    return hasWords ? translateIdentifier(old, dict) : old;
  };

  const originalText = new Map(); // keyOf -> {path,text}
  const remember = (f) => {
    const k = keyOf(f);
    if (!originalText.has(k))
      originalText.set(k, { path: real(f), text: fs.readFileSync(f, "utf8") });
  };
  const noteChange = (file, text, e, oldName, newName) => {
    const rec = result.changes.get(keyOf(file)) ?? { path: real(file), items: new Map() };
    const id = `${oldName}→${newName}`;
    const it = rec.items.get(id) ?? { count: 0, line: lineOf(text, e.start) };
    it.count++;
    rec.items.set(id, it);
    result.changes.set(keyOf(file), rec);
  };

  // JSDoc @param/@property ad aralıkları: yorum sayıldığı için değiştirilmez.
  const jsdocNameCache = new Map();
  const jsdocNameRanges = (sf) => {
    const k = keyOf(sf.fileName);
    if (jsdocNameCache.has(k) && jsdocNameCache.get(k).v === sf.version)
      return jsdocNameCache.get(k).r;
    const r = [];
    const visit = (n) => {
      if ((ts.isJSDocParameterTag(n) || ts.isJSDocPropertyTag(n)) && n.name)
        r.push([n.name.getStart(sf), n.name.end]);
      for (const c of n.getChildren(sf)) visit(c);
    };
    if (/\.[cm]?jsx?$/.test(sf.fileName) || /\/\*\*/.test(sf.text)) visit(sf);
    jsdocNameCache.set(k, { v: sf.version, r });
    return r;
  };

  let pendingPos = null; // null: ilk tur (hepsi); sonra: keyOf(file) -> Set(pos), düzenlemelerle kaydırılır
  const propertyOldNames = new Set();
  const MAX_ROUNDS = 50;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    // 1) Bildirimleri tara
    const tasks = [];
    const containers = new Map(); // container node -> Set(name)
    const addName = (c, n) => {
      let s = containers.get(c);
      if (!s) containers.set(c, (s = new Set()));
      s.add(n);
    };
    const scopeOf = (n) => {
      for (let c = n.parent; c; c = c.parent) {
        if (
          ts.isSourceFile(c) ||
          ts.isBlock(c) ||
          ts.isModuleBlock(c) ||
          ts.isCaseBlock(c) ||
          ts.isClassLike(c) ||
          ts.isInterfaceDeclaration(c) ||
          ts.isTypeLiteralNode(c) ||
          ts.isEnumDeclaration(c) ||
          ts.isObjectLiteralExpression(c) ||
          ts.isFunctionLike(c)
        )
          return c;
      }
      return undefined;
    };
    const scanned = new Set();
    for (const { ls } of services) {
      const program = ls.getProgram();
      for (const sf of program.getSourceFiles()) {
        if (sf.isDeclarationFile && !/\.d\.[cm]?ts$/.test(sf.fileName)) continue;
        if (!isRepoFile(sf.fileName)) continue;
        const k = keyOf(sf.fileName);
        if (scanned.has(k)) continue;
        scanned.add(k);
        const inS = inScope(sf.fileName);
        const visit = (n) => {
          if (
            ts.isImportSpecifier(n) ||
            ts.isNamespaceImport(n) ||
            (ts.isImportClause(n) && n.name)
          ) {
            const id = ts.isImportSpecifier(n) || ts.isNamespaceImport(n) ? n.name : n.name;
            if (id && inS) addName(sf, id.text);
          }
          if (ts.isIdentifier(n) && n.parent && n.parent.name === n) {
            const kindName = ts.SyntaxKind[n.parent.kind];
            if (DECL_KINDS.includes(kindName)) {
              const c = MEMBER_KINDS.has(kindName) ? n.parent.parent : scopeOf(n.parent);
              if (c) addName(c, n.text);
              if (inS && !(MEMBER_KINDS.has(kindName) && keepMembers.has(n.text))) {
                const nn = newNameFor(n.text);
                if (
                  nn !== n.text &&
                  (pendingPos === null || pendingPos.get(k)?.has(n.getStart(sf)))
                ) {
                  tasks.push({
                    file: sf.fileName,
                    sf,
                    pos: n.getStart(sf),
                    old: n.text,
                    nw: nn,
                    kind: kindName,
                    container: c,
                  });
                }
              }
            }
          }
          ts.forEachChild(n, visit);
        };
        visit(sf);
      }
    }
    if (!tasks.length) break;

    // 2) Çakışma denetimi
    const pending = new Map();
    for (const t of tasks) {
      if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(t.nw)) {
        result.errors.push(`${rel(t.file)}:${lineOf(t.sf.text, t.pos)} geçersiz yeni ad: ${t.nw}`);
        continue;
      }
      const existing = containers.get(t.container);
      if (existing?.has(t.nw)) {
        result.errors.push(
          `${rel(t.file)}:${lineOf(t.sf.text, t.pos)} çakışma: ${t.old} → ${t.nw} (aynı kapsamda ${t.nw} zaten bildirilmiş)`,
        );
      }
      let pset = pending.get(t.container);
      if (!pset) pending.set(t.container, (pset = new Map()));
      const prev = pset.get(t.nw);
      if (prev !== undefined && prev !== t.old) {
        result.errors.push(
          `${rel(t.file)}:${lineOf(t.sf.text, t.pos)} çakışma: ${t.old} ve ${prev} aynı kapsamda → ${t.nw}`,
        );
      }
      pset.set(t.nw, t.old);
    }
    if (result.errors.length) break;

    // 3) Yeniden adlandırma konumlarını hesapla
    const accepted = new Map(); // keyOf(file) -> {path, edits: Map("start:len" -> edit)}
    const overlaps = (rec, e) => {
      for (const o of rec.edits.values()) {
        if (o.start === e.start && o.length === e.length) {
          if (o.newText !== e.newText) return true;
          continue;
        }
        if (e.start < o.start + o.length && o.start < e.start + e.length) return true;
      }
      return false;
    };
    let progressed = false;
    for (const t of tasks) {
      const holders = services.filter((s) => s.ls.getProgram().getSourceFile(t.file));
      const locs = new Map(); // "key:start:len" -> edit
      let bad = null;
      const prefs = { providePrefixAndSuffixTextForRename: true, allowRenameOfImportPath: false };
      for (const { ls } of holders) {
        const info = ls.getRenameInfo(t.file, t.pos, prefs);
        if (!info.canRename) {
          bad = `rename edilemez (${info.localizedErrorMessage ?? "bilinmeyen"})`;
          break;
        }
        const found = ls.findRenameLocations(t.file, t.pos, false, false, prefs) ?? [];
        for (const loc of found) {
          const lf = loc.fileName;
          if (!isRepoFile(lf)) {
            bad = `bildirim repo dışına uzanıyor (${norm(lf)})`;
            break;
          }
          const sf = ls.getProgram().getSourceFile(lf);
          if (
            sf &&
            jsdocNameRanges(sf).some(([a, b]) => loc.textSpan.start >= a && loc.textSpan.start < b)
          )
            continue;
          const e = {
            start: loc.textSpan.start,
            length: loc.textSpan.length,
            newText: (loc.prefixText ?? "") + t.nw + (loc.suffixText ?? ""),
          };
          locs.set(`${keyOf(lf)}:${e.start}:${e.length}`, { file: lf, e });
        }
        if (bad) break;
      }
      if (bad) {
        warn(`${rel(t.file)}:${lineOf(t.sf.text, t.pos)} ${t.old} atlandı: ${bad}`);
        t.handled = true;
        continue;
      }
      let conflict = false;
      let fresh = 0;
      for (const { file, e } of locs.values()) {
        const rec = accepted.get(keyOf(file));
        if (rec && overlaps(rec, e)) {
          conflict = true;
          break;
        }
      }
      if (conflict) continue; // sonraki turda yeniden hesaplanır
      t.handled = true;
      for (const { file, e } of locs.values()) {
        const k = keyOf(file);
        let rec = accepted.get(k);
        if (!rec) accepted.set(k, (rec = { path: real(file), edits: new Map(), meta: new Map() }));
        const id = `${e.start}:${e.length}`;
        if (!rec.edits.has(id)) {
          rec.edits.set(id, e);
          rec.meta.set(id, [t.old, t.nw]);
          fresh++;
        }
      }
      if (fresh) {
        result.symbolsRenamed++;
        result.referencesChanged += fresh;
        if (MEMBER_KINDS.has(t.kind)) propertyOldNames.add(t.old);
        progressed = true;
      }
    }

    // 4) Uygula (belleğe)
    for (const rec of accepted.values()) {
      remember(rec.path);
      const text = H.readText(rec.path);
      for (const [id, e] of rec.edits) {
        const [o, n] = rec.meta.get(id);
        noteChange(rec.path, text, e, o, n);
      }
      H.setText(rec.path, applyEdits(text, rec.edits.values()));
    }
    {
      const next = new Map();
      for (const t of tasks) {
        if (t.handled) continue;
        const k = keyOf(t.file);
        const rec = accepted.get(k);
        let p = t.pos;
        if (rec)
          for (const e of rec.edits.values()) if (e.start < t.pos) p += e.newText.length - e.length;
        if (!next.has(k)) next.set(k, new Set());
        next.get(k).add(p);
      }
      pendingPos = next;
    }
    if (!progressed) break;
    log(`tur ${round + 1}: ${result.symbolsRenamed} simge`);
  }
  if (result.errors.length) return finish();

  // ---- Dosya yeniden adlandırma ------------------------------------------
  const pairs = new Map(); // old abs -> new abs
  for (const [o, n] of Object.entries(fileMap))
    pairs.set(path.resolve(root, o), path.resolve(root, n));
  for (const [o, n] of [...pairs]) {
    const oe = /(\.(?:[cm]?[jt]s|tsx|jsx))$/.exec(o)?.[1];
    const ne = /(\.(?:[cm]?[jt]s|tsx|jsx))$/.exec(n)?.[1];
    if (!oe || !ne) continue;
    const ob = o.slice(0, -oe.length);
    const nb = n.slice(0, -ne.length);
    if (/\.test$/.test(ob)) continue;
    const sibs = [];
    if (oe === ".mjs" || oe === ".cjs")
      sibs.push([
        `${ob}.d${oe === ".mjs" ? ".mts" : ".cts"}`,
        `${nb}.d${ne === ".mjs" ? ".mts" : ".cts"}`,
      ]);
    for (const ext of [".ts", ".tsx", ".mts", ".mjs", ".cjs", ".js"])
      sibs.push([`${ob}.test${ext}`, `${nb}.test${ext}`]);
    for (const [so, seconds] of sibs)
      if (fs.existsSync(so) && !pairs.has(so)) pairs.set(so, seconds);
  }
  const fileEditsAcc = new Map();
  const movedTo = new Map(); // keyOf(eski) -> yeni mutlak yol
  for (const [o, n] of pairs) if (fs.existsSync(o)) movedTo.set(keyOf(o), path.resolve(n));
  const fmt = ts.getDefaultFormatCodeSettings?.() ?? {};
  for (const [o, n] of pairs) {
    if (!fs.existsSync(o)) {
      result.errors.push(`dosya yok: ${rel(o)}`);
      continue;
    }
    if (fs.existsSync(n)) result.errors.push(`hedef zaten var: ${rel(n)}`);
    const edits = new Map();
    for (const { ls } of services) {
      let ch;
      try {
        ch = ls.getEditsForFileRename(real(o), norm(path.resolve(n)), fmt, {
          allowRenameOfImportPath: true,
        });
      } catch {
        continue;
      }
      for (const fc of ch) {
        if (!isRepoFile(fc.fileName)) continue;
        // own: taşınan dosyanın kendi içindeki göreli yollar (hedef eski yerinde sayılır).
        const own = keyOf(fc.fileName) === keyOf(o);
        for (const tc of fc.textChanges) {
          const id = `${keyOf(fc.fileName)}:${tc.span.start}:${tc.span.length}`;
          let newText = tc.newText;
          // İçe aktaran da taşınıyorsa dil servisi yolu onun eski klasörüne göre verir: yeni klasörüne göre yeniden kur.
          const moved = own ? undefined : movedTo.get(keyOf(fc.fileName));
          if (moved && newText.startsWith(".")) {
            const target = path.resolve(path.dirname(real(fc.fileName)), newText);
            let spec = norm(path.relative(path.dirname(moved), target));
            if (!spec.startsWith(".")) spec = "./" + spec;
            newText = spec;
          }
          edits.set(id, {
            file: fc.fileName,
            own,
            e: { start: tc.span.start, length: tc.span.length, newText },
          });
        }
      }
    }
    for (const [id, v] of edits) {
      // Hedefi de taşınan bir import için iki düzenleme çakışır: hedefin taşınmasından gelen (own değil) geçerlidir.
      const prev = fileEditsAcc.get(id);
      if (!prev || (prev.own && !v.own)) fileEditsAcc.set(id, v);
    }
  }
  if (result.errors.length) return finish();
  const byFile = new Map();
  for (const { file, e } of fileEditsAcc.values()) {
    const k = keyOf(file);
    if (!byFile.has(k)) byFile.set(k, { path: real(file), edits: [] });
    byFile.get(k).edits.push(e);
  }
  for (const rec of byFile.values()) {
    remember(rec.path);
    const text = H.readText(rec.path);
    for (const e of rec.edits)
      noteChange(
        rec.path,
        text,
        e,
        text.slice(e.start, e.start + e.length).replace(/\s+/g, " "),
        e.newText.replace(/\s+/g, " "),
      );
    try {
      H.setText(rec.path, applyEdits(text, rec.edits));
    } catch (err) {
      result.errors.push(`${rel(rec.path)}: ${err.message}`);
    }
  }
  if (result.errors.length) return finish();

  // ---- Uyarılar: özellik adı dize olarak da geçiyor mu? ---------------------
  if (propertyOldNames.size) {
    try {
      const names = [...propertyOldNames].filter((n) => /^[\w$]+$/.test(n));
      if (names.length) {
        const re = new RegExp(`(["'\`])(${names.join("|")})\\1`, "g");
        const list = execFileSync("git", ["ls-files", "-z"], {
          cwd: root,
          maxBuffer: 1 << 28,
          windowsHide: true,
        })
          .toString()
          .split("\0");
        const hits = new Map();
        for (const f of list) {
          if (!/\.(?:[cm]?[jt]sx?|json|sql)$/.test(f) || /lock|\.min\./.test(f)) continue;
          let txt;
          try {
            txt = fs.readFileSync(path.join(root, f), "utf8");
          } catch {
            continue;
          }
          for (const m of txt.matchAll(re)) {
            const h = hits.get(m[2]) ?? new Map();
            h.set(f, (h.get(f) ?? 0) + 1);
            hits.set(m[2], h);
          }
        }
        for (const [n, h] of hits) {
          const fl = [...h]
            .slice(0, 5)
            .map(([f, c]) => `${f}(${c})`)
            .join(", ");
          warn(
            `özellik adı "${n}" dize olarak da geçiyor (${h.size} dosya; olası tel/DB anahtarı): ${fl}${h.size > 5 ? ", ..." : ""}`,
          );
        }
      }
    } catch (err) {
      warn(`dize taraması yapılamadı: ${err.message}`);
    }
  }
  // Dosya adı değişince kalan metinsel başvurular
  if (pairs.size) {
    try {
      const list = execFileSync("git", ["ls-files", "-z"], {
        cwd: root,
        maxBuffer: 1 << 28,
        windowsHide: true,
      })
        .toString()
        .split("\0");
      const stems = [...pairs.keys()]
        .map((o) => path.basename(o).replace(/\.(?:d\.)?[cm]?[jt]sx?$/, ""))
        .filter((s) => /^[\w.-]+$/.test(s));
      const uniq = [...new Set(stems)].map((s) => s.replace(/[.]/g, "\\."));
      if (uniq.length) {
        const re = new RegExp(`[/"'\`](${uniq.join("|")})(?:\\.[cm]?[jt]sx?)?["'\`]`);
        const found = [];
        for (const f of list) {
          if (!/\.(?:[cm]?[jt]sx?|json|ps1|md|ya?ml)$/.test(f) || /lock/.test(f)) continue;
          if (pairs.has(path.resolve(root, f))) continue;
          let txt;
          try {
            txt = H.readText(path.join(root, f)) ?? "";
          } catch {
            continue;
          }
          const m = re.exec(txt);
          if (m) found.push(`${f}:${lineOf(txt, m.index)} ${m[0]}`);
        }
        if (found.length)
          warn(
            `eski dosya adına metinsel başvuru kalmış olabilir (elle bakın):\n    ${found.slice(0, 25).join("\n    ")}${found.length > 25 ? `\n    ... +${found.length - 25}` : ""}`,
          );
      }
    } catch (err) {
      warn(`dosya adı taraması yapılamadı: ${err.message}`);
    }
  }

  // ---- Yaz ------------------------------------------------------------------
  if (!opts.dryRun) {
    for (const [k, v] of H.overlay) {
      const orig = originalText.get(k);
      if (orig && orig.text !== v) fs.writeFileSync(orig.path, v);
    }
    for (const [o, n] of pairs) {
      fs.mkdirSync(path.dirname(n), { recursive: true });
      try {
        execFileSync("git", ["mv", o, n], { cwd: root, stdio: "pipe", windowsHide: true });
      } catch (err) {
        result.errors.push(
          `git mv ${rel(o)} ${rel(n)} başarısız: ${err.stderr?.toString() ?? err.message}`,
        );
      }
    }
  }
  for (const [o, n] of pairs) result.filesRenamed.push(`${rel(o)} → ${rel(n)}`);
  return finish();

  function finish() {
    return result;
  }
}

// ---- CLI --------------------------------------------------------------------
function parseArgs(argv) {
  const a = { scope: [], projects: [], dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--map") a.map = argv[++i];
    else if (v === "--words") a.words = argv[++i];
    else if (v === "--scope") a.scope.push(argv[++i]);
    else if (v === "--project") a.projects.push(argv[++i]);
    else if (v === "--root") a.root = argv[++i];
    else if (v === "--dry-run") a.dryRun = true;
    else throw new Error(`Bilinmeyen bağımsız değişken: ${v}`);
  }
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (
    !args.map ||
    (!args.scope.length &&
      !Object.keys(JSON.parse(fs.readFileSync(args.map, "utf8")).files ?? {}).length)
  ) {
    console.error(
      "Kullanım: node scripts/rename-symbols.mjs --map <map.json> --scope <dizin> [--words <w.json>] [--project <tsconfig>] [--dry-run]",
    );
    process.exit(2);
  }
  const t0 = Date.now();
  const res = await renameSymbols({
    root: args.root ?? process.cwd(),
    map: JSON.parse(fs.readFileSync(args.map, "utf8")),
    words: args.words ? JSON.parse(fs.readFileSync(args.words, "utf8")) : undefined,
    scope: args.scope,
    projects: args.projects,
    dryRun: args.dryRun,
    log: (m) => console.error(m),
  });
  if (res.errors.length) {
    console.error("HATA (hiçbir dosya yazılmadı):");
    for (const e of res.errors) console.error("  " + e);
    process.exit(1);
  }
  const rootAbs = path.resolve(args.root ?? process.cwd());
  if (args.dryRun) {
    for (const rec of res.changes.values()) {
      const items = [...rec.items]
        .map(([id, it]) => `${id} x${it.count} (ilk satır ${it.line})`)
        .join("; ");
      console.log(`${norm(path.relative(rootAbs, rec.path))}: ${items}`);
    }
  }
  for (const w of res.warnings) console.warn("UYARI: " + w);
  console.log(
    `${args.dryRun ? "[dry-run] " : ""}özet: ${res.symbolsRenamed} simge, ${res.referencesChanged} başvuru, ${res.changes.size} dosya değişti, ${res.filesRenamed.length} dosya taşındı, ${res.warnings.length} uyarı, ${((Date.now() - t0) / 1000).toFixed(1)} sn`,
  );
  for (const f of res.filesRenamed) console.log("  taşınan: " + f);
}

if (isMainModule(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
