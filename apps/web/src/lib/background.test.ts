import { describe, expect, it } from "vitest";
import {
  backgroundList,
  finishedList,
  pauseReason,
  progressRatio,
  taskName,
  remainingText,
  shortCommand,
  ownerOf,
  counter,
  durationText,
  type Namer,
} from "./background";
import { claudeName, findCommandProcess, commandWords } from "./background-process";

const NOW = Date.parse("2026-12-03T06:00:00Z");
const a: Namer = {
  rolAdi: (r) => ({ calisan4: "Luna", calisan2: "Byte" })[r] ?? r,
  kullanici: "Ali",
};

describe("iş adı ve kısa komut", () => {
  it("insan etiketi büyük harfle; komut kategoriye iner", () => {
    expect(taskName({ etiket: "günlük tam test", cmd: "node test-slot.mjs" })).toBe(
      "Günlük tam test",
    );
    expect(taskName({ etiket: "npx vitest run nazik", tur: "test" })).toBe("Testler");
    expect(taskName({ etiket: "npm run typecheck" })).toBe("Tip denetimi");
    expect(taskName({ etiket: "cad calistir motor.py", tur: "render" })).toBe("Görüntü oluşturma");
    expect(taskName({ cmd: "npm run dev -- --port 4300" })).toBe("Deneme sunucusu");
    expect(taskName({ cmd: "npx electron-vite build" })).toBe("Derleme");
    expect(taskName({ cmd: "echo x" })).toBe("Komut");
  });

  it("kısa komut: nazik öneki, yönlendirme ve uzun yollar atılır", () => {
    expect(shortCommand("nazik calistir --etiket x -- npm test > C:/w/log.txt 2>&1")).toBe(
      "npm test",
    );
    expect(shortCommand("node C:\\workspace\\sistem\\scripts\\test-slot.mjs")).toBe(
      "node test-slot.mjs",
    );
    expect(shortCommand("a ".repeat(80)).length).toBeLessThanOrEqual(90);
  });
});

describe("sahip", () => {
  it("kullanıcı > çalışan adı > sistem > bilinmiyor", () => {
    expect(ownerOf({ sahip: "kullanici", rol: "calisan4" }, a)).toEqual({
      tur: "kullanici",
      ad: "Ali",
    });
    expect(ownerOf({ rol: "calisan4" }, a)).toEqual({
      tur: "calisan",
      ad: "Luna",
      rol: "calisan4",
    });
    expect(ownerOf({ kaynak: "sistem" }, a)).toEqual({ tur: "sistem", ad: "Sistem" });
    expect(ownerOf({}, a)).toEqual({ tur: "bilinmiyor", ad: "Bilinmiyor" });
  });
});

describe("liste", () => {
  const throttle = {
    calisan: [
      {
        pid: 10,
        etiket: "günlük tam test",
        cmd: "node test-slot.mjs",
        kaynak: "sistem",
        proje: "sistem",
        durum: "calisiyor" as const,
        basladi: NOW - 4 * 60_000,
        sureMs: 4 * 60_000,
        tahminMs: 19 * 60_000,
        kosu: 1,
        tahminDusen: true,
        log: "1796-10.log",
      },
    ],
    sirada: [
      {
        pid: 11,
        etiket: "npm run build",
        cmd: "npm run build",
        rol: "calisan2",
        yer: 2,
        beklemeMs: 60_000,
      },
    ],
    birakilan: [],
  };
  const commands = [
    {
      rol: "calisan4",
      id: "b1",
      komut: "npx vitest run apps/web",
      cikti: "C:/T/b1.output",
      zaman: new Date(NOW - 120_000).toISOString(),
      proje: "workspace",
    },
    {
      rol: "calisan4",
      id: "b2",
      komut: "npm run dev",
      zaman: new Date(NOW - 3_600_000).toISOString(),
    },
    // nazik'le başlatılmış komut sırada zaten var: listede bir kez
    {
      rol: "calisan2",
      id: "b3",
      komut: "nazik calistir -- npm run build",
      zaman: new Date(NOW).toISOString(),
    },
  ];

  it("çalışanlar, komutlar, sıradakiler; sahip ve tahmin doğru; nazik komutu tekrarlanmaz", () => {
    const l = backgroundList(throttle, commands, a, NOW, (k) =>
      k.id === "b2" ? NOW - 20 * 60_000 : NOW,
    );
    expect(l.map((i) => [i.anahtar, i.ad, i.sahip.ad, i.durum])).toEqual([
      ["n:10", "Günlük tam test", "Sistem", "calisiyor"],
      ["k:calisan4:b1", "Testler", "Luna", "calisiyor"],
      ["k:calisan4:b2", "Deneme sunucusu", "Luna", "sessiz"],
      ["n:11", "Derleme", "Byte", "sirada"],
    ]);
    expect(l[0]).toMatchObject({
      tahminMs: 19 * 60_000,
      tahminDusen: true,
      cikti: { tur: "log", ad: "1796-10.log" },
    });
    expect(l[1]).toMatchObject({
      proje: "workspace",
      cikti: { tur: "komut", rol: "calisan4", id: "b1" },
    });
    expect(l[2]!.neden).toBe("son çıktı 20 dk önce");
    expect(l[3]).toMatchObject({ neden: "2. sırada", basladi: NOW - 60_000 });
  });

  it("kalan süre: tahminden; aşınca 'aştı'; tahmin yoksa yok", () => {
    const [is] = backgroundList(throttle, [], a, NOW);
    expect(remainingText(is!, NOW)).toEqual({ metin: "~15 dk kaldı" });
    expect(remainingText(is!, NOW + 20 * 60_000)).toEqual({
      metin: "tahmini (19 dk) aştı",
      asti: true,
    });
    expect(progressRatio(is!, NOW)).toBeCloseTo(4 / 19);
    const [, k] = backgroundList(throttle, commands, a, NOW);
    expect(remainingText(k!, NOW)).toBeUndefined();
    expect(progressRatio(k!, NOW)).toBeUndefined();
  });

  it("duraklatma nedeni: sıcaklık, odak, öne alma", () => {
    expect(pauseReason({ durum: "duraklatildi", sicak: "91 °C", tur: "render" })).toBe(
      "CPU sıcak (91 °C)",
    );
    expect(pauseReason({ durum: "calisiyor", sicak: "91 °C", tur: "test" })).toBe(
      "CPU sıcak (91 °C), yavaşlatıldı",
    );
    expect(pauseReason({ durum: "duraklatildi", duraklatan: "odak modu" })).toBe("Odak modu açık");
    expect(pauseReason({ durum: "calisiyor" })).toBeUndefined();
  });

  it("biten: test işinde geçti/düştü, diğerinde bitti/hata", () => {
    const b = finishedList(
      [
        {
          etiket: "günlük tam test",
          kaynak: "sistem",
          sureMs: 1_139_766,
          kod: 1,
          bitti: NOW,
          log: "1-2.log",
        },
        { etiket: "npm run build", rol: "calisan2", sureMs: 60_000, kod: 0, bitti: NOW - 1 },
        { etiket: "npx vitest run", tur: "test", sureMs: 1000, kod: 0, bitti: NOW - 2 },
      ],
      a,
    );
    expect(b.map((x) => [x.ad, x.sahip.ad, x.sonuc])).toEqual([
      ["Günlük tam test", "Sistem", "dustu"],
      ["Derleme", "Byte", "bitti"],
      ["Testler", "Bilinmiyor", "gecti"],
    ]);
    expect(b[0]!.cikti).toEqual({ tur: "log", ad: "1-2.log" });
  });

  it("süre metinleri", () => {
    expect(durationText(45_000)).toBe("45 sn");
    expect(durationText(16 * 60_000 + 20_000)).toBe("16 dk");
    expect(durationText(65 * 60_000)).toBe("1 sa 5 dk");
    expect(counter(245_000)).toBe("4:05");
    expect(counter(3_729_000)).toBe("1:02:09");
  });
});

describe("arka plan komutunun süreci", () => {
  const processes = [
    {
      pid: 100,
      ad: "calisan4",
      cocuklar: [
        {
          pid: 101,
          cmd: `"C:\\Git\\bin\\bash.exe" -c "source snap.sh && eval 'npx vitest run apps/web' < /dev/null"`,
          baslangic: NOW - 5000,
        },
        {
          pid: 102,
          cmd: `"C:\\Git\\bin\\bash.exe" -c "eval 'npx vitest run apps/web' < /dev/null"`,
          baslangic: NOW - 600_000,
        },
        { pid: 103, cmd: `"C:\\Git\\bin\\bash.exe" -c "eval 'npm run dev'"`, baslangic: NOW },
      ],
    },
    {
      pid: 200,
      ad: "calisan2",
      cocuklar: [{ pid: 201, cmd: "bash -c npx vitest run apps/web", baslangic: NOW }],
    },
  ];

  it("rolün Claude sürecinin çocuğu, komut sözcükleri tutan, başlangıcı kayda en yakın", () => {
    expect(
      findCommandProcess(processes, "calisan4", "npx vitest run apps/web", NOW - 4000),
    ).toEqual({
      pid: 101,
      baslangic: NOW - 5000,
    });
    expect(
      findCommandProcess(processes, "calisan4", "npx vitest run apps/web", NOW - 590_000)!.pid,
    ).toBe(102);
    expect(findCommandProcess(processes, "calisan4", "npm run build", NOW)).toBeNull();
    expect(findCommandProcess(processes, "calisan9", "npm run dev", NOW)).toBeNull();
  });

  it("--name ve komut sözcükleri", () => {
    expect(claudeName("C:\\v\\claude.exe --name calisan4 --model x")).toBe("calisan4");
    expect(claudeName('claude.exe --name "koordinator" -p')).toBe("koordinator");
    expect(claudeName("claude.exe --model x")).toBeUndefined();
    expect(commandWords(`echo "a" && npm test 2>&1`)).toEqual(["echo", "npm", "test"]);
  });
});
