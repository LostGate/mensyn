// Mensyn katkı/hata bildirimi/sürüm betiklerinin ortak parçaları: ana deponun adresi, GitHub kısa adı,
// `gh` çağrısı (denemede MENSYN_GH ile sahtesi), kişisel veri ayıklama.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir, hostname, userInfo } from "node:os";
import { join, resolve } from "node:path";
import * as cv from "../packages/shared/src/core-version.mjs";
import { dataFolder } from "../packages/shared/src/yerlesim.mjs";

/** @param {string[]} args @param {string} cwd */
export function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** @param {string[]} args @param {string} cwd */
export function tryGit(args, cwd) {
  try {
    return { ok: true, out: git(args, cwd) };
  } catch (e) {
    const err = /** @type {any} */ (e);
    return { ok: false, out: `${err.stdout ?? ""}${err.stderr ?? ""}`.trim() || err.message };
  }
}

/** "https://github.com/a/b.git", "git@github.com:a/b.git" → "a/b"; GitHub değilse null. @param {string} url */
export function githubSlug(url) {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(String(url ?? "").trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * Ana deponun adresi: kullanıcı kurulumunda yalın klonun origin'i, geliştiricide checkout'un origin'i.
 * @param {string} root
 */
export function upstreamUrl(root) {
  const p = cv.corePaths(root);
  const dir = cv.isCoreLayout(root) ? p.repo : p.system;
  const r = tryGit(["remote", "get-url", "origin"], dir);
  return r.ok ? r.out : null;
}

/**
 * `gh` (GitHub CLI). MENSYN_GH bir .mjs ise node ile çalışır (uçtan uca denemede sahte gh).
 * @param {string[]} args @param {{ cwd?: string, input?: string }} [o]
 */
export function gh(args, o = {}) {
  const fake = process.env.MENSYN_GH;
  const [cmd, pre] = fake
    ? /\.m?js$/i.test(fake)
      ? [process.execPath, [fake]]
      : [fake, []]
    : ["gh", []];
  return execFileSync(cmd, [...pre, ...args], {
    cwd: o.cwd,
    input: o.input,
    encoding: "utf8",
    windowsHide: true,
    stdio: [o.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    timeout: 120_000,
  }).trim();
}

/** Kurulumdaki kişi adı (setup.json), ayıklama için. @param {string} root */
function ownerNames(root) {
  const names = [];
  for (const f of [
    join(dataFolder(root), "config", "setup.json"),
    join(dataFolder(root), "kurulum.json"),
  ]) {
    try {
      const j = JSON.parse(readFileSync(f, "utf8"));
      for (const k of ["name", "ad", "ownerName", "displayName", "hitap", "address"]) {
        const v = j?.[k] ?? j?.profile?.[k] ?? j?.profil?.[k];
        if (typeof v === "string" && v.trim().length >= 3) names.push(v.trim());
      }
    } catch {
      // yoksa
    }
  }
  return names;
}

const escapeRe = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Kişisel veriyi ayıklar: kök/ev klasörü yolları, kullanıcı ve bilgisayar adı, kurulumdaki ad, e-posta,
 * IP, Tailscale adı, anahtar/token benzeri uzun diziler.
 * @param {string} text @param {{ root?: string, names?: string[] }} [o]
 */
export function scrub(text, o = {}) {
  let s = String(text ?? "");
  const paths = [];
  if (o.root) paths.push([resolve(o.root), "<root>"]);
  paths.push([homedir(), "~"]);
  for (const [p, label] of paths) {
    for (const v of new Set([
      p,
      p.replace(/\\/g, "/"),
      p.replace(/\\/g, "\\\\"),
      p.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replace(/\\/g, "/"),
    ])) {
      s = s.replace(new RegExp(escapeRe(v), "gi"), label);
    }
  }
  s = s
    .replace(
      /\b(?:sk-ant-|sk-|ghp_|gho_|ghu_|ghs_|github[_]pat_|xox[abp]-|AKIA)[A-Za-z0-9_-]{8,}/g,
      "<secret>",
    )
    .replace(
      /\b(?:Bearer|token|Authorization)\s*[:=]\s*\S+/gi,
      (m) => `${m.split(/[:=]/)[0]}: <secret>`,
    )
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>")
    .replace(/\b[\w-]+\.[\w-]+\.ts\.net\b/gi, "<host>")
    .replace(/\b(?!127\.0\.0\.1\b)(?:\d{1,3}\.){3}\d{1,3}\b/g, "<ip>")
    .replace(/\b[A-Za-z0-9+/]{40,}={0,2}/g, "<redacted>");
  const words = [
    userInfo().username,
    hostname(),
    ...(o.names ?? []),
    ...(o.root ? ownerNames(o.root) : []),
  ].filter((w) => w && w.length >= 3);
  for (const w of new Set(words)) s = s.replace(new RegExp(`\\b${escapeRe(w)}\\b`, "gi"), "<name>");
  return s;
}

/** Kök: betiğin bulunduğu `system`in üstü (sürüm klasöründen çalışsa da `<kök>`). @param {string} here */
export function defaultRoot(here) {
  const sys = resolve(here, "..");
  const parent = resolve(sys, "..");
  // core\vX\scripts → <kök>
  return /[\\/]core$/i.test(parent) ? resolve(parent, "..") : parent;
}
