#!/usr/bin/env node
// nazik: render/encode gibi ağır işleri oyunu kasmadan çalıştırır.
// Kullanım:
//   nazik calistir [--bos-dk N] [--oncelik] [--kullanici] [--gpu] [--son-an ISO] [--etiket ad] [--bagimsiz] [--kapanir] -- <komut> [argümanlar]
//                                                         ağır iş sırası + düşük öncelik + meşgulken %50 kapasite
//     --oncelik: bekleyenlerin önüne geçer (calisma teslim kontrolü); --etiket: sırada görünen ad;
//     --bagimsiz: başlatan Claude Code oturumu kapanınca iş kapanmasın (yalnız bilerek bağımsız işler)
//     --kullanici: kullanıcının elle istediği iş (ör. CAD Project testi): en üst öncelik (teslim kontrolünün
//                de önünde), askıya alınabilen render'ı duraklatır, odak modunda da başlar
//     --gpu: GPU işi (ör. GPU testi): GPU slotunda koşar. Blender/cad calistir/ComfyUI kendiliğinden GPU'dur;
//            GPU işi CPU işleriyle (test, derleme, ffmpeg) aynı anda koşar, GPU işleri birbirini bekler.
//     --son-an ISO (ya da THROTTLE_LAST_AT): işin teslim anı (ör. yayın günü 12:00); son ana 6 saatten az
//            kalan render'ı öncelikli test iş başına toplam en çok ~5 dk duraklatabilir.
//     Deneme sunucusu nazik'le açılmaz: kapanmayan komut (npm run dev/serve/start/preview/watch,
//     next dev, vite, electron ., --watch) reddedilir (çıkış 2); kendiliğinden bitiyorsa --kapanir.
//     --yalniz: CPU havuzunu tek başına kullanır (yalnız günlük tam test; ekip işleri kullanmaz): çalışırken
//            başka CPU işi başlamaz, beklerken arkasındakiler onu geçmez.
//     Boşta iş: slotu tutan iş 4 dk CPU kullanmaz ve çıktı vermezse slotu bırakır (iş kapanmaz;
//     başlatan oturum kapanmışsa 1 dk); 30 sn kesintisiz etkin olursa geri alır. Ayar: bosSn, sahipsizBosSn.
//   nazik yardim                                          kullanım özeti
//   nazik odak ac [dk] | kapat | durum                    "Ben test ediyorum": render'lar duraklar, yeni ağır iş
//                                                         başlamaz (--kullanici hariç); dk (varsayılan 30) dolunca kapanır
//   nazik bekle [--bos-dk N]                              yalnız bekle: boşta ve meşgul değilken döner
//   nazik durum                                           şu an meşgul mü (neden), boşta süresi, CPU sıcaklığı
//   nazik isler                                           render sırası (çalışan + bekleyenler; render: kare/toplam, tahmini bitiş) ve diğer nazik işleri
// Ağır iş: tam test koşusu, derleme, yük/benchmark/tarama, Blender/ComfyUI/Remotion, Playwright (heavy.mjs).
// Ekip terminallerinde PreToolUse kancası (hook.mjs) bunları nazik'siz çalıştırtmaz.
// Öne alma: test/teslim kontrolü (tam test, typecheck, calisma teslim) sıraya girince slotu tutan
// Blender/cad calistir/ffmpeg işi askıya alınır ("duraklatıldı"), test bitince kaldığı yerden sürer;
// askıya alınamayan iş (Remotion vb.) öne alınmaz, test eskisi gibi bekler.
// Slot: makine genelinde aynı anda en çok `slot` (varsayılan 1) `nazik calistir` işi çalışır; sonrakiler sırada bekler
// ("sırada (n. sırada)"). Sahibi ölen sıra girişi bırakılır. Sıra klasörü: THROTTLE_QUEUE ya da veri\nazik-sira.
//   nazik durdur <pid>                                    nazik işini tüm ağacıyla kapatır (pid: nazik
//                                                         ya da altındaki herhangi bir süreç; başkasına dokunmaz)
// İş ağacı Job Object'te (KILL_ON_JOB_CLOSE): nazik ölürse, başlatan süreç ya da başlatan Claude Code
// oturumu kapanırsa ağaç da kapanır.
// Örnek: nazik calistir -- cad calistir render.py
//        nazik calistir --bos-dk 10 -- node pipeline/run.mjs
// Meşgul: tam ekran uygulama, oyun süreci (Steam/Epic/Riot/Roblox…), başka süreçlerin GPU'su ≥ %30.
// Ayar: <kök>\veri\nazik.json → { "gpuEsik": 30, "oyunlar": ["ad"], "haric": ["ad"], "aralikSn": 10, "mesgulKapasite": 50, "slot": 1, "gpuSlot": 1, "testSlot": 1, "bosSn": 240, "sahipsizBosSn": 60, "sicaklikEsik": 90, "sicaklikSakin": 80 }
// Dinamik slot: "otoSlot": true → CPU/test slotu aktif çalışan sayısıyla orantılı (çekirdek, boş RAM, sıcaklık sınırlı; dynamic-slot.mjs).
// CPU sıcaklığı eşikte (90 °C) iş duraklar (test %25'e iner), 80 °C altında sürer; sicaklikEsik null → kapalı.
// mesgulKapasite: meşgulken CPU yüzdesi (affinity + iş nesnesi sınırı); 0 → eski dondurma (Remotion'da riskli).
// Meşgul başlayan işe THROTTLE_CAPACITY geçer (Remotion concurrency, Blender --threads ölçeklenir).
// THROTTLE_DISABLED=1 → kontrol yok, yalnız düşük öncelik.
import { commandArgv } from "../shared/src/komut-adlari.mjs";
import { wait, run, stop, status, tasks, lowerOwnPriority, spawnCommand } from "./throttle.mjs";
import { progressText } from "./progress.mjs";
import { openFocus, closeFocus, focusText, readFocus, durationText } from "./focus.mjs";
import { salutation } from "./root.mjs";
import { slotLine } from "./dynamic-slot.mjs";

const [command, ...rest] = commandArgv("nazik", process.argv.slice(2));
const STATUS = {
  calisiyor: "çalışıyor",
  duraklatildi: "duraklatıldı",
  sirada: "sırada   ",
  birakti: "slotu bıraktı",
};
const USAGE =
  "Kullanım: nazik calistir [--bos-dk N] [--oncelik] [--kullanici] [--gpu] [--son-an ISO] [--etiket ad] [--bagimsiz] [--kapanir] -- <komut> [argümanlar]";
const HELP = [
  "nazik: ağır işleri (tam test, derleme, render, yük testi) makine genelinde tek sırada çalıştırır.",
  USAGE,
  "  nazik isler | durum | bekle [--bos-dk N] | odak ac [dk] | odak kapat | durdur <pid>",
  "GPU işi (Blender, cad calistir, ComfyUI, --gpu) ayrı slotta: CPU işleriyle aynı anda koşar, GPU işleri birbirini bekler.",
  "Deneme sunucusu nazik'le açılmaz: npm run dev/serve/start/preview/watch, next dev, vite, electron ., --watch",
  "  reddedilir; nazik'siz run_in_background ile başlat, işin bitince kendi PID'inle kapat. Bitiyorsa: --kapanir.",
  "Boşta iş: slotu tutan iş 4 dk CPU kullanmaz ve çıktı vermezse slotu bırakır (iş kapatılmaz; başlatan",
  "  oturum kapanmışsa 1 dk); 30 sn kesintisiz etkin olursa geri alır. Sahibine ve koordinatöre bildirilir.",
].join("\n");

function fail(message) {
  console.error(`nazik: ${message}`);
  process.exit(1);
}

switch (command) {
  case "calistir": {
    const i = rest.indexOf("--");
    const flags = i >= 0 ? rest.slice(0, i) : [];
    const [cmd, ...args] = i >= 0 ? rest.slice(i + 1) : rest;
    // `--` yoksa bayrak komut sayılmasın (`nazik calistir --help` sıraya girip bekliyordu)
    if (!cmd || (i < 0 && cmd.startsWith("-"))) fail(USAGE);
    const idleMinutes = flags.includes("--bos-dk")
      ? Number(flags[flags.indexOf("--bos-dk") + 1])
      : 0;
    const label = flags.includes("--etiket") ? flags[flags.indexOf("--etiket") + 1] : undefined;
    const priority = flags.includes("--oncelik") ? 1 : 0;
    const independent = flags.includes("--bagimsiz");
    const user = flags.includes("--kullanici");
    const exits = flags.includes("--kapanir");
    const gpu = flags.includes("--gpu");
    const alone = flags.includes("--yalniz");
    const lastMoment = flags.includes("--son-an")
      ? flags[flags.indexOf("--son-an") + 1]
      : undefined;
    if (lastMoment !== undefined && !Number.isFinite(Date.parse(lastMoment)))
      fail(`--son-an tarih olarak okunamadı: ${lastMoment} (ör. 2026-11-05T12:00:00+03:00)`);
    if ((process.env.THROTTLE_DISABLED ?? process.env.NAZIK_KAPALI) === "1") {
      lowerOwnPriority();
      process.exitCode = await new Promise((res) =>
        spawnCommand(cmd, args).on("exit", (c) => res(c ?? 1)),
      );
      break;
    }
    process.exitCode = await run(cmd, args, {
      idleMinutes: idleMinutes,
      etiket: label,
      oncelik: priority,
      independent,
      kullanici: user,
      exits,
      ...(gpu ? { havuz: "gpu" } : {}),
      ...(alone ? { yalniz: true } : {}),
      sonAn: lastMoment,
    });
    break;
  }
  case "bekle": {
    const idleMinutes = rest.includes("--bos-dk") ? Number(rest[rest.indexOf("--bos-dk") + 1]) : 0;
    await wait({ idleMinutes });
    break;
  }
  case "durum": {
    const d = await status();
    const mode = d.capacity ? `%${d.capacity} kapasiteyle sürer` : "dondurulur (mesgulKapasite 0)";
    console.log(
      d.reason ? `meşgul — ${d.reason} → render ${mode}` : "boş — render tam kapasite çalışır",
    );
    console.log(`meşgulken: ${mode}`);
    console.log(
      `kullanıcı boşta: ${d.idleSeconds} sn${d.gpu ? "" : " (nvidia-smi yok: GPU kontrolü kapalı)"}`,
    );
    const full = (h) => d.runningJobs.filter((j) => j.havuz === h).length;
    console.log(
      `${slotLine({ cpu: full("cpu"), slot: d.slot, gpu: full("gpu"), gpuSlot: d.gpuSlot, testSlot: d.testSlot, oto: d.oto })}${d.pending ? ` · ${d.pending} sırada` : ""}`,
    );
    for (const j of d.runningJobs)
      console.log(
        `  ${j.duraklatildi ? "duraklatıldı" : "çalışıyor"}  ${j.havuz.toUpperCase()}  PID ${j.pid}  ${j.cmd}${j.sicak ? `  (CPU sıcak: ${j.sicak})` : ""}`,
      );
    console.log(
      d.heat.c === null
        ? `CPU sıcaklığı: okunamıyor — sıcaklık koruması kapalı${d.heat.esik ? "" : " (ayarda da kapalı)"}`
        : `CPU sıcaklığı: ${d.heat.c} °C (${d.heat.kaynak === "lhm" ? "LibreHardwareMonitor" : "ACPI termal bölge"})${d.heat.esik ? ` — ${d.heat.esik} °C'de iş duraklar, ${d.heat.calm} °C altında sürer` : " — koruma ayarda kapalı"}`,
    );
    break;
  }
  case "isler": {
    const {
      queue,
      birakilan: released,
      outsideQueue,
      slot,
      gpuSlot,
      testSlot,
      oto,
      odak: focus,
    } = await tasks();
    const full = (h) => queue.filter((j) => j.havuz === h && j.durum !== "sirada").length;
    if (!queue.length && !released.length && !outsideQueue.length)
      console.log("çalışan nazik işi yok");
    console.log(slotLine({ cpu: full("cpu"), slot, gpu: full("gpu"), gpuSlot, testSlot, oto }));
    if (focus.acik) console.log(`odak modu: ${focusText(focus)}`);
    for (const j of queue) {
      const who = [j.sahip === "kullanici" ? salutation() : j.rol, j.proje]
        .filter(Boolean)
        .join(" · ");
      const patch = j.ilerleme
        ? `  · ${progressText(j.ilerleme, durationText)}`
        : j.durum === "sirada" && Date.parse(j.sirayaGiris)
          ? `  · bekleme ${durationText(Date.now() - Date.parse(j.sirayaGiris))}`
          : "";
      console.log(
        `${j.queue}. ${STATUS[j.durum]}  ${j.havuz.toUpperCase()}  PID ${j.pid}  ${j.etiket}${who ? `  [${who}]` : ""}${j.oncelik ? "  (öncelikli)" : ""}${j.sonAn ? `  (son an: ${j.sonAn})` : ""}${j.duraklatan ? `  (duraklatan: ${j.duraklatan})` : ""}${patch}`,
      );
    }
    for (const j of released) {
      const who = [j.rol, j.proje].filter(Boolean).join(" · ");
      console.log(
        `-  ${STATUS.birakti}  PID ${j.pid}  ${j.etiket}${who ? `  [${who}]` : ""}  (boşta; iş sürüyor${j.sahipOldu ? ", başlatan oturum kapalı" : ""})`,
      );
    }
    for (const j of outsideQueue)
      console.log(`sıra dışı (eski sürüm/iç içe)  PID ${j.pid}  ${j.baslangic}  ${j.cmd}`);
    break;
  }
  case "odak": {
    const [sub, minutes] = rest;
    try {
      if (sub === "ac") {
        const o = openFocus(minutes, {
          acan: (process.env.WORKSPACE_ROLE ?? process.env.WORKSPACE_ROL) || undefined,
        });
        console.log(`odak modu ${focusText(o)}`);
        console.log(
          "askıya alınabilen render'lar ~1 sn içinde duraklar; yeni ağır iş başlamaz (--kullanici hariç)",
        );
      } else if (sub === "kapat") {
        console.log(
          closeFocus()
            ? "odak modu kapatıldı; duraklayan işler sürüyor"
            : "odak modu zaten kapalıydı",
        );
      } else if (sub === "durum" || sub === undefined) {
        const o = readFocus();
        console.log(`odak modu: ${focusText(o)}${o.doldu ? " (süresi doldu)" : ""}`);
      } else fail("Kullanım: nazik odak ac [dk] | kapat | durum");
    } catch (e) {
      fail(e.message);
    }
    break;
  }
  case "durdur": {
    const pid = Number(rest[0]);
    if (!Number.isInteger(pid) || pid <= 0) fail("Kullanım: nazik durdur <pid>");
    try {
      const r = await stop(pid);
      console.log(
        `durduruldu: nazik ${r.nazik}, ${r.closed.length} süreç (${r.closed.join(", ")})`,
      );
    } catch (e) {
      fail(e.message);
    }
    break;
  }
  case "yardim":
  case "--help":
  case "-h":
    console.log(HELP);
    break;
  default:
    fail(`Komutlar: calistir, bekle, durum, isler, odak, durdur, yardim\n${HELP}`);
}
