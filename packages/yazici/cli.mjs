#!/usr/bin/env node
// yazici: Bambu Lab P1S'e yerel ağdan erişim (MQTT 8883 durum/komut, FTPS 990 SD kart).
// Kullanım:
//   yazici durum [--json]                         yazıcının anlık durumu (dosya, yüzde, sıcaklıklar, AMS)
//   yazici dosyalar [yol]                         SD karttaki dosyalar (varsayılan: kök ve /cache)
//   yazici son [--indir klasor]                   son baskının dosyası; --indir ile bilgisayara kopyalar
//   yazici dilimle <model.stl|.3mf> [--cikti x.gcode.3mf] [--makine m.json] [--islem i.json]
//                  [--filament f.json;g.json] [--plaka 0]
//                                                 Bambu Studio ile dilimler (3mf projesi kendi ayarlarıyla)
//   yazici gonder <dosya.gcode.3mf> (--ams 0,1 | --ams-yok) [--plaka 1] [--sd] [--onayla]
//                                                 SD karta yükler ve baskıyı başlatır. --onayla olmadan
//                                                 yalnızca ne yapılacağını gösterir. --sd: dosya zaten SD kartta.
// Ayarlar .env'de: BAMBU_IP, BAMBU_SERIAL, BAMBU_ACCESS_CODE (kod hiçbir çıktıya yazılmaz), BAMBU_STUDIO.
import { commandArgv } from "../shared/src/komut-adlari.mjs";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  settings,
  printCommand,
  merge,
  sliceArguments,
  statusSummary,
  missingSettings,
  topics,
  PUSHALL,
  sdName,
  tlsConnect,
} from "./lib/bambu.mjs";
import { Ftps } from "./lib/ftps.mjs";
import { mqttConnect } from "./lib/mqtt.mjs";

const [command, ...rest] = commandArgv("yazici", process.argv.slice(2));
const flags = new Map();
const args = [];
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (a.startsWith("--")) {
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(a.slice(2), next);
      i++;
    } else flags.set(a.slice(2), true);
  } else args.push(a);
}

function fail(message, code = 1) {
  console.error(`yazici: ${message}`);
  process.exit(code);
}

function printer() {
  const a = settings();
  const missing = missingSettings(a);
  if (missing.length)
    fail(
      `${missing.join(", ")} ayarlanmamış. ${a.envFile} dosyasına ekleyin (yazıcı ekranı → Ayarlar → Ağ/WLAN: IP ve erişim kodu; Cihaz: seri numarası).`,
    );
  return { ...a, connect: tlsConnect(a.series) };
}

/** MQTT'ye bağlanır, tam durum ister, ilk tam raporu (ya da süre dolunca birikeni) döndürür. */
async function getStatus(y, { duration = 8000, stayOpen } = {}) {
  const { report, request } = topics(y.series);
  const accumulation = {};
  let resolveFn;
  const first = new Promise((r) => (resolveFn = r));
  const socket = await y.connect(y.ip, 8883);
  const client = await mqttConnect(socket, {
    clientId: `workspace-${randomBytes(4).toString("hex")}`,
    username: "bblp",
    password: y.kod,
    subscription: report,
    onMessage: (_k, data) => {
      try {
        const j = JSON.parse(data);
        if (j.print) {
          merge(accumulation, j.print);
          if (j.print.command === "push_status" && j.print.gcode_state !== undefined) resolveFn();
        }
      } catch {
        // JSON olmayan ileti yok sayılır
      }
    },
  });
  client.publish(request, PUSHALL);
  await Promise.race([first, new Promise((r) => setTimeout(r, duration))]);
  if (stayOpen) return { client, accumulation };
  client.close();
  return { accumulation };
}

async function openFtps(y) {
  const f = new Ftps(y.connect, y.ip, 990);
  await f.open("bblp", y.kod);
  return f;
}

function date(t) {
  return t ? t.toISOString().slice(0, 16).replace("T", " ") : "?";
}

function size(n) {
  return n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`;
}

async function fileList(f, paths) {
  const out = [];
  for (const path of paths) {
    try {
      for (const d of await f.list(path))
        out.push({ ...d, path: `${path.replace(/\/$/, "")}/${d.ad}` });
    } catch (e) {
      if (path === "/") throw e;
    }
  }
  return out;
}

switch (command) {
  case "durum": {
    const y = printer();
    const { accumulation } = await getStatus(y);
    if (!accumulation.gcode_state) fail("yazıcıdan durum raporu gelmedi");
    const o = statusSummary(accumulation);
    if (flags.has("json")) {
      console.log(JSON.stringify(o, null, 2));
      break;
    }
    console.log(`Durum: ${o.durumTr}${o.yuzde != null ? ` · %${o.yuzde}` : ""}`);
    if (o.is || o.dosya) console.log(`İş: ${o.is ?? "-"} (${o.dosya ?? "-"})`);
    if (o.katman) console.log(`Katman: ${o.katman}`);
    if (o.kalanDk) console.log(`Kalan: ${o.kalanDk} dk`);
    console.log(`Nozul: ${o.nozul ?? "?"} °C · Tabla: ${o.tabla ?? "?"} °C`);
    for (const t of o.ams)
      console.log(
        `AMS yuva ${t.yuva}: ${t.tur}${t.ad ? ` ${t.ad}` : ""}${t.renk ? ` ${t.renk}` : ""}`,
      );
    if (o.hms) console.log(`Uyarı (HMS): ${o.hms}`);
    break;
  }

  case "dosyalar": {
    const y = printer();
    const f = await openFtps(y);
    try {
      const list = await fileList(f, args.length ? args : ["/", "/cache"]);
      list.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
      for (const d of list)
        console.log(
          `${date(d.date)}  ${d.klasor ? "     <klasör>" : size(d.size).padStart(12)}  ${d.path}`,
        );
    } finally {
      await f.close();
    }
    break;
  }

  case "son": {
    const y = printer();
    const { accumulation } = await getStatus(y);
    const o = statusSummary(accumulation);
    const f = await openFtps(y);
    try {
      const list = (await fileList(f, ["/", "/cache"])).filter(
        (d) => !d.klasor && /\.(3mf|gcode)$/i.test(d.ad),
      );
      list.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
      // Yazıcının bildirdiği son iş adı; yoksa SD karttaki en yeni baskı dosyası.
      const name = o.dosya ? basename(o.dosya) : null;
      const matching =
        (name && list.find((d) => d.ad === name)) ||
        (o.is && list.find((d) => d.ad.startsWith(o.is))) ||
        list[0];
      console.log(`Yazıcının son işi: ${o.is ?? "-"} (${o.dosya ?? "-"}), durum: ${o.durumTr}`);
      if (!matching) fail("SD kartta baskı dosyası bulunamadı");
      console.log(
        `SD karttaki dosya: ${matching.path} · ${size(matching.size)} · ${date(matching.date)}`,
      );
      const target = flags.get("indir");
      if (typeof target === "string") {
        mkdirSync(resolve(target), { recursive: true });
        const path = join(resolve(target), matching.ad);
        writeFileSync(path, await f.download(matching.path));
        console.log(`İndirildi: ${path}`);
      }
    } finally {
      await f.close();
    }
    break;
  }

  case "dilimle": {
    const model = args[0] && resolve(args[0]);
    if (!model || !existsSync(model))
      fail("kullanım: yazici dilimle <model.stl|.3mf> [--cikti ...]");
    const a = settings();
    if (!existsSync(a.studio))
      fail(`Bambu Studio bulunamadı: ${a.studio} (BAMBU_STUDIO ayarlayın)`);
    const output = resolve(
      typeof flags.get("cikti") === "string"
        ? flags.get("cikti")
        : model.replace(/(\.gcode)?\.(3mf|stl|step|stp|obj)$/i, "") + ".gcode.3mf",
    );
    const filaments =
      typeof flags.get("filament") === "string" ? flags.get("filament").split(";") : [];
    const stl = !/\.3mf$/i.test(model);
    if (stl && !(flags.get("makine") && flags.get("islem") && filaments.length))
      fail(
        "STL/STEP için --makine, --islem ve --filament profil dosyaları gerekli (3mf projesi kendi ayarlarını taşır)",
      );
    const argv = sliceArguments({
      model,
      output: output,
      makine: flags.get("makine") && resolve(flags.get("makine")),
      processProfile: flags.get("islem") && resolve(flags.get("islem")),
      filaments: filaments.map((p) => resolve(p)),
      plate: Number(flags.get("plaka") ?? 0),
    });
    if (stl) argv.unshift("--arrange", "1", "--orient", "1");
    const r = spawnSync(a.studio, argv, {
      encoding: "utf8",
      windowsHide: true,
      timeout: 15 * 60_000,
    });
    if (r.status !== 0 || !existsSync(output))
      fail(
        `dilimleme başarısız (çıkış ${r.status}):\n${(r.stderr || r.stdout || "").slice(-2000)}`,
      );
    console.log(`Dilimlendi: ${output}`);
    break;
  }

  case "gonder": {
    const file = args[0];
    if (!file)
      fail("kullanım: yazici gonder <dosya.gcode.3mf> (--ams 0,1 | --ams-yok) [--onayla]");
    const sd = flags.has("sd");
    const local = sd ? null : resolve(file);
    if (local && !existsSync(local)) fail(`dosya yok: ${local}`);
    if (local && !/\.3mf$/i.test(local)) fail("yalnızca dilimlenmiş .gcode.3mf gönderilebilir");
    if (!flags.has("ams") && !flags.has("ams-yok"))
      fail(
        "filament kaynağını açıkça verin: --ams 0,1 (3mf'deki her filament için AMS yuvası) ya da --ams-yok",
      );
    const ams = flags.has("ams-yok")
      ? null
      : String(flags.get("ams"))
          .split(",")
          .map((x) => Number(x.trim()));
    if (ams && ams.some((n) => !Number.isInteger(n) || n < 0 || n > 15))
      fail("--ams yuvaları 0-15 arası tam sayı olmalı");
    const name = sd ? basename(file) : sdName(basename(local));
    const plate = Number(flags.get("plaka") ?? 1);
    const plan = `${sd ? "SD karttaki" : "Yüklenecek"} dosya: ${name} · plaka ${plate} · ${ams ? `AMS yuvaları ${ams.join(",")}` : "harici makara"}`;
    if (!flags.has("onayla")) {
      console.log(
        `${plan}\nBaskı BAŞLATILMADI. Başlatmak için aynı komutu --onayla ile çalıştırın.`,
      );
      process.exit(2);
    }
    const y = printer();
    const { client, accumulation } = await getStatus(y, { stayOpen: true });
    try {
      if (["RUNNING", "PREPARE", "PAUSE"].includes(accumulation.gcode_state))
        fail(`yazıcı meşgul (${statusSummary(accumulation).durumTr}); baskı başlatılmadı`);
      if (!sd) {
        const f = await openFtps(y);
        try {
          await f.load(`/${name}`, readFileSync(local));
        } finally {
          await f.close();
        }
        console.log(`Yüklendi: /${name}`);
      }
      client.publish(topics(y.series).request, printCommand({ dosya: name, plate: plate, ams }));
      // Yazıcının işi kabul ettiğini görmek için kısa bekleme.
      await new Promise((r) => setTimeout(r, 6000));
      const o = statusSummary(accumulation);
      console.log(
        `${plan}\nBaskı komutu gönderildi. Yazıcı durumu: ${o.durumTr}${o.is ? ` (${o.is})` : ""}`,
      );
    } finally {
      client.close();
    }
    break;
  }

  default:
    console.log(
      readFileSync(new URL(import.meta.url), "utf8")
        .split("\n")
        .slice(1, 15)
        .join("\n")
        .replace(/^\/\/ ?/gm, ""),
    );
    if (command) process.exit(1);
}
process.exit(0);
