// Sürüm klasörü güncellemesi: gerçek git (yalın klon + worktree) ve gerçek bağlantı (set-junction.ps1),
// servisler/derleme/DB sahte. Senaryolar plan 4. Aşama 3 test listesi: başarılı güncelleme, sağlık hatası,
// göç hatası (DB geri gelir), hazırlık/disk dolu (hiçbir şey durmaz), çevirmeden önce/sonra çökme,
// sürüm küçültme, elle önceki sürüme dönüş, kilit, eski sürüm temizliği.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as cv from "../packages/shared/src/core-version.mjs";
import {
  adopt,
  prepareVersion,
  recover,
  restore,
  runUpdate,
  setJunctionPs,
  SimulatedCrash,
  status,
} from "./core-update.mjs";

const win = process.platform === "win32";
const temps = [];
const temp = (prefix) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const git = (args, cwd) =>
  execFileSync("git", args, { cwd, encoding: "utf8", windowsHide: true }).trim();

/**
 * Ana depo: her sürümde version.txt ve (v0.3.0'da) bir göç. Etiketler Aşama 2 gibi SSH imzalı; v0.6.0
 * imzasız, v0.7.0 güvenilmeyen anahtarla imzalı (ikisi de kurulmamalı).
 */
let upstream;
let releaseKey;
let otherKey;
const signedTag = (key, tag, cwd) =>
  git(
    [
      "-c",
      "gpg.format=ssh",
      "-c",
      `user.signingkey=${key.replace(/\\/g, "/")}`,
      "tag",
      "-s",
      tag,
      "-m",
      tag,
    ],
    cwd,
  );
beforeAll(() => {
  if (!win) return;
  const keys = temp("core-keys-");
  releaseKey = join(keys, "release");
  otherKey = join(keys, "other");
  for (const k of [releaseKey, otherKey])
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "t", "-f", k], {
      windowsHide: true,
    });
  upstream = temp("core-up-");
  git(["init", "-q", "-b", "main"], upstream);
  git(["config", "user.email", "t@example.invalid"], upstream);
  git(["config", "user.name", "t"], upstream);
  writeFileSync(
    join(upstream, "allowed_signers"),
    `release@mensyn namespaces="git" ${readFileSync(`${releaseKey}.pub`, "utf8").trim()}\n`,
  );
  writeFileSync(join(upstream, ".gitignore"), "node_modules/\n.next/\n");
  for (const [v, body] of [
    ["0.1.0", ""],
    ["0.2.0", "Surum-notu: Yeni kart"],
    ["0.3.0", "Surum-notu: Göçlü sürüm"],
    ["0.4.0", ""],
  ]) {
    writeFileSync(join(upstream, "version.txt"), v);
    writeFileSync(join(upstream, "migrations.txt"), v === "0.3.0" ? "1" : "0");
    git(["add", "-A"], upstream);
    git(["commit", "-q", "-m", `Release ${v}`, ...(body ? ["-m", body] : [])], upstream);
    signedTag(releaseKey, `v${v}`, upstream);
  }
  signedTag(releaseKey, "v0.5.0-beta.1", upstream);
  writeFileSync(join(upstream, "version.txt"), "0.5.0-beta.2");
  git(["commit", "-qam", "Release 0.5.0-beta.2", "-m", "Surum-notu: Beta düzeltmesi"], upstream);
  signedTag(releaseKey, "v0.5.0-beta.2", upstream);
  writeFileSync(join(upstream, "version.txt"), "0.6.0");
  git(["commit", "-qam", "Unsigned 0.6.0"], upstream);
  git(["tag", "-a", "v0.6.0", "-m", "v0.6.0"], upstream);
  // Sahte: kendi anahtarını allowed_signers'a ekleyip kendisi imzalar.
  writeFileSync(join(upstream, "version.txt"), "0.7.0");
  writeFileSync(
    join(upstream, "allowed_signers"),
    `release@mensyn namespaces="git" ${readFileSync(`${otherKey}.pub`, "utf8").trim()}\n`,
  );
  git(["commit", "-qam", "Forged 0.7.0"], upstream);
  signedTag(otherKey, "v0.7.0", upstream);
}, 60_000);

/** Sahte servisler: "çalışan" sürüm ve DB (göç sayısı) dosyada. */
function fakeOps(root, o = {}) {
  const calls = [];
  const db = join(root, "data", "db.json");
  mkdirSync(join(root, "data"), { recursive: true });
  if (!existsSync(db)) writeFileSync(db, JSON.stringify({ migrations: 0, rows: ["a"] }));
  const readDb = () => JSON.parse(readFileSync(db, "utf8"));
  const ops = {
    calls,
    records: [],
    log: () => {},
    install: (dir) => {
      calls.push(["install", dir]);
      if (o.installFails) throw new Error("npm ci failed");
      mkdirSync(join(dir, "node_modules"), { recursive: true });
    },
    build: (dir) => {
      calls.push(["build", dir]);
      mkdirSync(join(dir, "apps", "web", ".next"), { recursive: true });
      writeFileSync(join(dir, "apps", "web", ".next", "BUILD_ID"), "x");
      writeFileSync(
        join(dir, "apps", "web", ".next", "workspace-build.txt"),
        git(["rev-parse", "HEAD"], dir),
      );
    },
    smoke: () => calls.push(["smoke"]),
    snapshotDb: (dest) => {
      writeFileSync(dest, readFileSync(db));
      return readDb().migrations;
    },
    migrationCount: () => readDb().migrations,
    restoreDb: (snap, keep) => {
      mkdirSync(keep, { recursive: true });
      writeFileSync(join(keep, "failed-db.json"), readFileSync(db));
      writeFileSync(db, readFileSync(snap));
    },
    stopServices: (dir) => calls.push(["stop", dir.split(/[\\/]/).pop()]),
    startServices: () => {
      const v = readFileSync(join(root, "system", "version.txt"), "utf8");
      calls.push(["start", v]);
      // Açılışta göç: sürüm göç taşıyorsa DB'ye yazılır.
      const m = Number(readFileSync(join(root, "system", "migrations.txt"), "utf8"));
      if (m > 0)
        writeFileSync(db, JSON.stringify({ ...readDb(), migrations: readDb().migrations + m }));
      if (o.startFailsFor === v) throw new Error(`migration failed in ${v}`);
    },
    teamSnapshot: () => {},
    teamCheck: () => {
      if (o.teamFailsFor === readFileSync(join(root, "system", "version.txt"), "utf8"))
        throw new Error("team check failed");
    },
    health: () => {
      if (o.healthFailsFor === readFileSync(join(root, "system", "version.txt"), "utf8"))
        throw new Error("health failed");
    },
    setJunction: (link, target) => {
      calls.push(["junction", target.split(/[\\/]/).pop()]);
      setJunctionPs(link, target);
    },
    record: (s, d, v) => ops.records.push({ status: s, detail: d, version: v }),
  };
  return ops;
}

function newRoot(tag = "v0.1.0") {
  const root = temp("core-root-");
  const ops = fakeOps(root);
  adopt({ root, upstream, tag }, ops);
  return root;
}
const active = (root) => readFileSync(join(root, "system", "version.txt"), "utf8");
const db = (root) => JSON.parse(readFileSync(join(root, "data", "db.json"), "utf8"));

describe.skipIf(!win)("core-version", () => {
  it("sürüm sırası: beta kararlıdan küçük, sayılar sayısal", () => {
    expect(cv.compareVersions("v0.10.0", "v0.9.9")).toBeGreaterThan(0);
    expect(cv.compareVersions("v1.0.0-beta.2", "v1.0.0")).toBeLessThan(0);
    expect(cv.compareVersions("v1.0.0-beta.2", "v1.0.0-beta.10")).toBeLessThan(0);
    expect(cv.parseVersion("main")).toBeNull();
    expect(cv.verifyTarget({ current: "v0.2.0", target: "v0.1.0" }).ok).toBe(false);
    expect(cv.verifyTarget({ current: "v0.2.0", target: "v0.1.0", allowDowngrade: true }).ok).toBe(
      true,
    );
  });

  it("adopt: system bağlantısı, kararlı kanalda beta yok, yeni sürüm ve notlar", () => {
    const root = newRoot();
    expect(cv.isCoreLayout(root)).toBe(true);
    expect(cv.currentVersion(root)).toBe("v0.1.0");
    expect(cv.availableVersions(root)).toEqual([
      "v0.1.0",
      "v0.2.0",
      "v0.3.0",
      "v0.4.0",
      "v0.6.0",
      "v0.7.0",
    ]);
    expect(cv.availableVersions(root, "beta")).toContain("v0.5.0-beta.1");
    expect(status(root)).toMatchObject({
      layout: true,
      current: "v0.1.0",
      newest: "v0.4.0",
      previous: null,
    });
    expect(cv.releaseBodies(root, "v0.1.0", "v0.3.0").join("\n")).toContain(
      "Surum-notu: Yeni kart",
    );
  });

  it("beta kurulum yeni betayı görür ve kurar; imzasız/sahte kararlı etiket atlanır", () => {
    const root = newRoot("v0.5.0-beta.1");
    expect(cv.channelFor("v0.5.0-beta.1")).toBe("beta");
    expect(cv.channelFor("v0.4.0")).toBe("stable");
    expect(cv.availableVersions(root)).toContain("v0.5.0-beta.2");
    expect(status(root)).toMatchObject({ current: "v0.5.0-beta.1", newest: "v0.5.0-beta.2" });
    expect(runUpdate({ root }, fakeOps(root)).result).toBe("done");
    expect(active(root)).toBe("0.5.0-beta.2");
  }, 180_000);

  it("gerçek klasör system'e dokunmaz (--move-existing yoksa)", () => {
    const root = temp("core-root-");
    mkdirSync(join(root, "system"));
    writeFileSync(join(root, "system", "keep.txt"), "x");
    expect(() =>
      adopt({ root, upstream, tag: "v0.1.0", skipInstall: true }, fakeOps(root)),
    ).toThrow(/real folder/);
    expect(readFileSync(join(root, "system", "keep.txt"), "utf8")).toBe("x");
  });
});

describe.skipIf(!win)("runUpdate", () => {
  it("başarılı: hazırla (eski çalışırken) → durdur → çevir → başlat; önceki tutulur", () => {
    const root = newRoot();
    const ops = fakeOps(root);
    const r = runUpdate({ root, to: "v0.2.0" }, ops);
    expect(r.result).toBe("done");
    expect(active(root)).toBe("0.2.0");
    const order = ops.calls.map((c) => c[0]);
    expect(order.indexOf("build")).toBeLessThan(order.indexOf("stop"));
    expect(order.indexOf("stop")).toBeLessThan(order.indexOf("junction"));
    expect(ops.calls.find((c) => c[0] === "stop")[1]).toBe("v0.1.0");
    expect(cv.readState(root)).toMatchObject({ current: "v0.2.0", previous: "v0.1.0" });
    expect(cv.readJournal(root).phase).toBe("done");
    expect(ops.records.at(-1).status).toBe("basarili");
    expect(existsSync(join(root, "core", "update.lock"))).toBe(false);
  }, 60_000);

  it("sağlık geçmezse eski sürüme döner; göç yoksa DB'ye dokunmaz", () => {
    const root = newRoot();
    const ops = fakeOps(root, { healthFailsFor: "0.2.0" });
    const r = runUpdate({ root, to: "v0.2.0" }, ops);
    expect(r.result).toBe("rolled-back");
    expect(active(root)).toBe("0.1.0");
    expect(r.dbRestored).toBe(false);
    expect(ops.calls.filter((c) => c[0] === "start").map((c) => c[1])).toEqual(["0.2.0", "0.1.0"]);
    expect(ops.records.at(-1).status).toBe("geri_alindi");
    expect(cv.readState(root).current).toBe("v0.1.0");
    // Yeni sürüm klasörü yeniden deneme için kalır.
    expect(existsSync(join(root, "core", "v0.2.0"))).toBe(true);
  }, 60_000);

  it("göç hatası: yeni sürüm açılmaz → DB anlık kopyadan, başarısız DB yedekte kalır", () => {
    const root = newRoot("v0.2.0");
    const ops = fakeOps(root, { startFailsFor: "0.3.0" });
    const r = runUpdate({ root, to: "v0.3.0" }, ops);
    expect(r).toMatchObject({ result: "rolled-back", dbRestored: true });
    expect(active(root)).toBe("0.2.0");
    expect(db(root).migrations).toBe(0);
    const snap = cv.readJournal(root).snapshot;
    expect(JSON.parse(readFileSync(join(snap.dir, "failed-db.json"), "utf8")).migrations).toBe(1);
  }, 60_000);

  it("ekip kontrolü geçmezse de geri döner", () => {
    const root = newRoot();
    const r = runUpdate({ root, to: "v0.2.0" }, fakeOps(root, { teamFailsFor: "0.2.0" }));
    expect(r.result).toBe("rolled-back");
    expect(active(root)).toBe("0.1.0");
  }, 60_000);

  it("hazırlık hatası ve disk dolu: servisler hiç durmaz, bağlantı değişmez", () => {
    for (const o of [
      { ops: { installFails: true } },
      { simulate: "disk-full" },
      { simulate: "prepare-fail" },
    ]) {
      const root = newRoot();
      const ops = fakeOps(root, o.ops);
      const r = runUpdate({ root, to: "v0.2.0", simulate: o.simulate }, ops);
      expect(r.result).toBe("prepare-failed");
      expect(ops.calls.some((c) => c[0] === "stop" || c[0] === "junction")).toBe(false);
      expect(active(root)).toBe("0.1.0");
      expect(ops.records.at(-1).status).toBe("basarisiz");
    }
  }, 90_000);

  it("çevirdikten sonra süreç ölürse: recover eski sürüme döner, DB göç çalıştıysa geri gelir", () => {
    const root = newRoot("v0.2.0");
    const ops = fakeOps(root);
    expect(() => runUpdate({ root, to: "v0.3.0", simulate: "crash-after-switch" }, ops)).toThrow(
      SimulatedCrash,
    );
    expect(active(root)).toBe("0.3.0");
    expect(cv.readJournal(root).phase).toBe("switched");
    // Ölü süreç: soğuk başlangıçta start.ps1 recover çağırır (servisleri sonra kendisi açar).
    // Yeni sürüm açılıp göç uygulamış olsun (elektrik açılışta kesildi).
    writeFileSync(join(root, "data", "db.json"), JSON.stringify({ migrations: 1, rows: ["a"] }));
    const r = recover({ root, alive: () => false }, ops);
    expect(r).toEqual({ action: "rolled-back", junctionChanged: true });
    expect(active(root)).toBe("0.2.0");
    expect(db(root).migrations).toBe(0);
    expect(cv.readJournal(root).phase).toBe("rolled-back");
    // İkinci çağrı bir şey yapmaz.
    expect(recover({ root, alive: () => false }, ops).action).toBe("none");
  }, 60_000);

  it("çevirmeden önce kesilirse (yarım bağlantı adımı): bağlantı eski, yalnız işaretlenir", () => {
    const root = newRoot();
    const ops = fakeOps(root);
    expect(() => runUpdate({ root, to: "v0.2.0", simulate: "crash-before-switch" }, ops)).toThrow(
      SimulatedCrash,
    );
    expect(cv.readJournal(root).phase).toBe("switching");
    const r = recover({ root, alive: () => false }, ops);
    expect(r.action).toBe("rolled-back");
    expect(r.junctionChanged).toBe(false);
    expect(active(root)).toBe("0.1.0");
  }, 60_000);

  it("yaşayan süreç varken recover dokunmaz; kilit tutuluyken ikinci güncelleme beklemez, çıkar", () => {
    const root = newRoot();
    const ops = fakeOps(root);
    expect(() => runUpdate({ root, to: "v0.2.0", simulate: "crash-after-switch" }, ops)).toThrow(
      SimulatedCrash,
    );
    expect(recover({ root, alive: () => true }, ops).action).toBe("none");
    writeFileSync(join(root, "core", "update.lock"), JSON.stringify({ pid: 999999 }));
    expect(runUpdate({ root, to: "v0.3.0", alive: () => true }, ops).result).toBe("busy");
    // Sahibi ölmüş kilit devralınır; yarım güncelleme önce kapatılır, sonra yeni güncelleme yapılır.
    const r = runUpdate({ root, to: "v0.3.0", alive: () => false }, ops);
    expect(r.result).toBe("done");
    expect(active(root)).toBe("0.3.0");
  }, 90_000);

  it("eski sürüme kendiliğinden geçmez; elle 'önceki sürüme dön' geçer", () => {
    const root = newRoot();
    const ops = fakeOps(root);
    expect(runUpdate({ root, to: "v0.2.0" }, ops).result).toBe("done");
    expect(runUpdate({ root, to: "v0.1.0" }, ops).result).toBe("rejected");
    const back = runUpdate({ root, rollback: true }, ops);
    expect(back.result).toBe("done");
    expect(active(root)).toBe("0.1.0");
    expect(cv.readState(root)).toMatchObject({ current: "v0.1.0", previous: "v0.2.0" });
    // Önceki sürüm klasörü hazır: yeniden kurulum/derleme yok.
    expect(ops.calls.filter((c) => c[0] === "install").length).toBe(1);
  }, 90_000);

  it("en yeniye günceller ve etkin + önceki dışındaki sürümleri kaldırır", () => {
    const root = newRoot();
    const ops = fakeOps(root);
    runUpdate({ root, to: "v0.2.0" }, ops);
    const r = runUpdate({ root }, ops);
    expect(r).toMatchObject({ result: "done", to: "v0.4.0" });
    expect(cv.installedVersions(root)).toEqual(["v0.2.0", "v0.4.0"]);
    expect(runUpdate({ root }, ops).result).toBe("up-to-date");
  }, 90_000);

  it("sürüm klasörü düzeni yoksa (geliştirici kurulumu) hiçbir şey yapmaz", () => {
    const root = temp("core-dev-");
    mkdirSync(join(root, "system"));
    expect(runUpdate({ root }, fakeOps(root)).result).toBe("no-layout");
    expect(recover({ root, alive: () => false }, fakeOps(root)).action).toBe("none");
  });
});

describe.skipIf(!win)("imza ve bütünlük (Aşama 2, çekirdek kilidi)", () => {
  it("imzasız ve güvenilmeyen anahtarla imzalı etiket kurulmaz; en yeni imzalı seçilir", () => {
    const root = newRoot("v0.4.0");
    expect(cv.verifyTag(root, "v0.4.0")).toMatchObject({ ok: true, principal: "release@mensyn" });
    expect(cv.verifyTag(root, "v0.6.0")).toMatchObject({ ok: false, reason: "unsigned" });
    expect(cv.verifyTag(root, "v0.7.0")).toMatchObject({
      ok: false,
      reason: "signed by an untrusted key",
    });
    expect(status(root).newest).toBeNull();
    const ops = fakeOps(root);
    for (const to of ["v0.6.0", "v0.7.0"]) {
      const r = runUpdate({ root, to }, ops);
      expect(r.result).toBe("rejected");
      expect(r.reason).toMatch(/signature/);
    }
    expect(runUpdate({ root }, ops).result).toBe("up-to-date");
    expect(active(root)).toBe("0.4.0");
  }, 60_000);

  it("imzasız etiketle ilk kurulum reddedilir", () => {
    const root = temp("core-root-");
    expect(() =>
      adopt({ root, upstream, tag: "v0.6.0", skipInstall: true }, fakeOps(root)),
    ).toThrow(/signature: unsigned/);
    expect(existsSync(join(root, "system"))).toBe(false);
  }, 60_000);

  it("git'li dosyalar salt okunur; elle değişiklik yakalanır, temiz sürüme dönülür", () => {
    const root = newRoot("v0.2.0");
    const file = join(root, "system", "version.txt");
    expect(() => writeFileSync(file, "hacked")).toThrow();
    expect(cv.checkIntegrity(root).changed).toEqual([]);
    expect(cv.checkIntegrity(root)).toMatchObject({ state: "clean", version: "v0.2.0" });
    // Kullanıcı özniteliği kaldırıp değiştirir, yeni dosya ekler, değişikliği gizlemeye çalışır.
    execFileSync("attrib", ["-R", file], { windowsHide: true });
    writeFileSync(file, "hacked");
    writeFileSync(join(root, "system", "extra.mjs"), "x");
    const integ = cv.checkIntegrity(root);
    expect(integ.state).toBe("modified");
    expect(integ.changed).toEqual(expect.arrayContaining(["version.txt", "extra.mjs"]));
    git(["update-index", "--assume-unchanged", "version.txt"], join(root, "system"));
    expect(cv.checkIntegrity(root).changed).toContain("version.txt");
    const ops = fakeOps(root);
    const r = restore({ root }, ops);
    expect(r.result).toBe("restored");
    expect(active(root)).toBe("0.2.0");
    expect(existsSync(join(root, "system", "extra.mjs"))).toBe(false);
    expect(cv.checkIntegrity(root).state).toBe("clean");
    expect(() => writeFileSync(file, "again")).toThrow();
    expect(ops.calls.map((c) => c[0])).toEqual(["stop", "build", "start"]);
    expect(ops.records.at(-1).status).toBe("basarili");
    expect(restore({ root }, ops).result).toBe("clean");
  }, 60_000);

  it("önceden hazırlanmış hedef klasör değiştiyse güncelleme onu etiketten yeniden açar", () => {
    const root = newRoot("v0.1.0");
    const ops = fakeOps(root);
    expect(runUpdate({ root, to: "v0.2.0" }, ops).result).toBe("done");
    const prev = join(root, "core", "v0.1.0", "version.txt");
    execFileSync("attrib", ["-R", prev], { windowsHide: true });
    writeFileSync(prev, "tampered");
    expect(runUpdate({ root, rollback: true }, ops).result).toBe("done");
    expect(active(root)).toBe("0.1.0");
    expect(cv.checkIntegrity(root).state).toBe("clean");
  }, 90_000);

  it("etiket doğrulandıktan hemen sonra başka commit'e taşınsa da doğrulanan commit kurulur", () => {
    const root = newRoot("v0.1.0");
    const repo = cv.corePaths(root).repo;
    const signed = git(["rev-parse", "v0.2.0^{commit}"], repo);
    const unsigned = git(["rev-parse", "v0.6.0^{commit}"], repo);
    expect(cv.verifyTag(root, "v0.2.0")).toMatchObject({ ok: true, commit: signed });
    const ops = fakeOps(root);
    const log = ops.log;
    // İmza denetimi ile checkout arasında (ör. eşzamanlı `fetch --tags --force`) etiket taşınır.
    ops.log = (m) => {
      if (/: preparing$/.test(m)) git(["tag", "-f", "v0.2.0", unsigned], repo);
      log(m);
    };
    expect(runUpdate({ root, to: "v0.2.0" }, ops).result).toBe("done");
    expect(git(["rev-parse", "v0.2.0^{commit}"], repo)).toBe(unsigned);
    expect(active(root)).toBe("0.2.0");
    expect(git(["rev-parse", "HEAD"], join(root, "core", "v0.2.0"))).toBe(signed);
  }, 90_000);

  it("etiket imzasız commit'e taşınmışsa temiz sürüme dönüş ve hazırlık o kodu açmaz", () => {
    const root = newRoot("v0.2.0");
    const repo = cv.corePaths(root).repo;
    const file = join(root, "system", "version.txt");
    execFileSync("attrib", ["-R", file], { windowsHide: true });
    writeFileSync(file, "hacked");
    git(["tag", "-f", "v0.2.0", git(["rev-parse", "v0.6.0^{commit}"], repo)], repo);
    const ops = fakeOps(root);
    const r = restore({ root }, ops);
    expect(r.result).toBe("failed");
    expect(r.reason).toMatch(/signature/);
    expect(ops.calls).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe("hacked");
    expect(() => prepareVersion(root, "v0.6.0", ops)).toThrow(/verified commit/);
  }, 60_000);
});
