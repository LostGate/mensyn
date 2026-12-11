// Finds member names that describe wire data (JSON from fetch/EventSource/JSON.parse, bodies sent with
// JSON.stringify/postMessage, window globals) so they must not be renamed.
// node wire-audit.mjs <tsconfig> <map.json> <out.tsv> <scopePrefix>...   (cwd: repo root)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const root = process.cwd();
const ts = createRequire(path.join(root, "package.json"))("typescript");
const [tsconfig, mapPath, out, ...scopes] = process.argv.slice(2);
const map = JSON.parse(fs.readFileSync(mapPath, "utf8"));
const keep = new Set(map.keepMembers ?? []);
const renamed = new Set(
  Object.entries(map.symbols)
    .filter(([k, v]) => k !== v && !keep.has(k))
    .map(([k]) => k),
);
const cfg = ts.getParsedCommandLineOfConfigFile(
  path.resolve(tsconfig),
  {},
  { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
);
const program = ts.createProgram({ rootNames: cfg.fileNames, options: cfg.options });
const checker = program.getTypeChecker();
const rel = (f) => path.relative(root, f).split(path.sep).join("/");
const inScope = (f) => scopes.some((s) => rel(f).startsWith(s));
const inRepo = (f) => !f.includes("/node_modules/") && !f.endsWith(".d.ts");

const hits = new Map(); // name -> Set(why)
const seen = new Set();
const isAnyish = (t) => !!t && (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0;
function mark(type, why, depth = 0) {
  if (!type || depth > 8) return;
  if (seen.has(type)) return;
  seen.add(type);
  if (type.isUnionOrIntersection()) return type.types.forEach((t) => mark(t, why, depth + 1));
  if (type.flags & ts.TypeFlags.Object) {
    for (const a of checker.getTypeArguments?.(type) ?? []) mark(a, why, depth + 1);
    for (const a of type.aliasTypeArguments ?? []) mark(a, why, depth + 1);
    const si = type.getStringIndexType?.();
    if (si) mark(si, why, depth + 1);
    const ni = type.getNumberIndexType?.();
    if (ni) mark(ni, why, depth + 1);
    for (const p of type.getProperties()) {
      const decls = (p.declarations ?? []).filter((d) => inRepo(d.getSourceFile().fileName));
      if (!decls.length) continue;
      if (decls.some((d) => ts.isMethodDeclaration(d) || ts.isMethodSignature(d))) continue;
      const d0 = decls[0];
      if (renamed.has(p.name) && decls.some((d) => inScope(d.getSourceFile().fileName))) {
        if (!hits.has(p.name)) hits.set(p.name, new Set());
        const sf = d0.getSourceFile();
        hits
          .get(p.name)
          .add(
            `${rel(sf.fileName)}:${sf.getLineAndCharacterOfPosition(d0.getStart()).line + 1} <- ${why}`,
          );
      }
      let pt;
      try {
        pt = checker.getTypeOfSymbolAtLocation(p, d0);
      } catch {
        continue;
      }
      if (pt.getCallSignatures().length) continue;
      mark(pt, why, depth + 1);
    }
  }
}
const at = (n) => {
  const sf = n.getSourceFile();
  return `${rel(sf.fileName)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
};
const typeOf = (n) => {
  try {
    return checker.getTypeAtLocation(n);
  } catch {
    return undefined;
  }
};
const WIRE_CALL = /(^|\.)(postMessage|stringify|send)$/;
const TYPEARG_CALL = /json|fetch|getir|istek|request|load|yukle|swr|oku|read|parse/i;

for (const sf of program.getSourceFiles()) {
  if (!inRepo(sf.fileName) || !rel(sf.fileName).startsWith("apps/web/")) continue;
  const visit = (n) => {
    if (ts.isAsExpression(n) || ts.isTypeAssertionExpression?.(n)) {
      const src = typeOf(n.expression);
      const txt = n.expression.getText();
      if (isAnyish(src) || /^(window|globalThis|self|navigator)$/.test(txt))
        mark(checker.getTypeFromTypeNode(n.type), `as ${at(n)}`);
    } else if (ts.isVariableDeclaration(n) && n.type && n.initializer) {
      let init = n.initializer;
      if (ts.isAwaitExpression(init)) {
        if (isAnyish(typeOf(init))) mark(checker.getTypeFromTypeNode(n.type), `var ${at(n)}`);
      } else if (isAnyish(typeOf(init))) mark(checker.getTypeFromTypeNode(n.type), `var ${at(n)}`);
    } else if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const name = n.expression.getText();
      const sig = checker.getResolvedSignature(n);
      (n.arguments ?? []).forEach((a, i) => {
        if (WIRE_CALL.test(name)) mark(typeOf(a), `out ${name} ${at(a)}`);
        else if (isAnyish(typeOf(a)) && sig) {
          const p = sig.parameters[Math.min(i, sig.parameters.length - 1)];
          if (p) {
            const pt = checker.getTypeOfSymbolAtLocation(p, a);
            if (!isAnyish(pt)) mark(pt, `arg ${at(a)}`);
          }
        }
      });
      if (n.typeArguments && TYPEARG_CALL.test(name))
        for (const ta of n.typeArguments)
          mark(checker.getTypeFromTypeNode(ta), `typearg ${name} ${at(n)}`);
    } else if (ts.isReturnStatement(n) && n.expression && isAnyish(typeOf(n.expression))) {
      const fn = ts.findAncestor(n, (x) => ts.isFunctionLike(x));
      if (fn?.type) mark(checker.getTypeFromTypeNode(fn.type), `return ${at(n)}`);
    } else if (ts.isArrowFunction(n) && !ts.isBlock(n.body) && n.type && isAnyish(typeOf(n.body))) {
      mark(checker.getTypeFromTypeNode(n.type), `return ${at(n)}`);
    } else if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      isAnyish(typeOf(n.right))
    ) {
      const lt = typeOf(n.left);
      if (!isAnyish(lt)) mark(lt, `assign ${at(n)}`);
    } else if (
      ts.isParameter(n) &&
      n.type &&
      (ts.isArrowFunction(n.parent) || ts.isFunctionExpression(n.parent))
    ) {
      const ctx = checker.getContextualType(n.parent);
      const sig = ctx?.getCallSignatures()[0];
      const idx = n.parent.parameters.indexOf(n);
      const p = sig?.parameters[idx];
      if (p && isAnyish(checker.getTypeOfSymbolAtLocation(p, n)))
        mark(checker.getTypeFromTypeNode(n.type), `cbparam ${at(n)}`);
    } else if (ts.isInterfaceDeclaration(n) && n.name.text === "Window") {
      mark(checker.getTypeAtLocation(n.name), `Window ${at(n)}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
const rows = [...hits]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([n, w]) => [n, map.symbols[n], w.size, [...w].slice(0, 3).join(" | ")].join("\t"));
fs.writeFileSync(out, rows.join("\n") + "\n");
console.log(`${rows.length} wire member name(s)`);
