// Uçtan uca: ekip kartındaki "İzin ver" paneli açmadan izni verir (2026-11-19).
// Geçici veritabanına sahte bir izin istemi (çalışan, calisan5) yazılır; terminal sunucusu sahtedir
// (WS_URL portunun bir fazlası, bu betik açar) ve gelen tuşları kaydeder. Canlı ekibe dokunulmaz.
// Denetlenen: karttaki düğme tıklanınca terminale tek seferlik "1" gider, ayrıntı penceresi açılmaz,
// düğmelerin yerinde "İzin verildi" çıkar; "Ayrıntı" pencereyi açar; sunucu reddederse kartta hata.
// Kullanım (sistem kökünden):
//   1) DB_PATH=<geçici>/ws.db WORKSPACE_ROOT=<geçici> WEB_PORT=4231 node apps/web/scripts/calistir.mjs dev
//   2) DB_PATH=<aynı> WS_URL=http://127.0.0.1:4231 npx tsx apps/web/scripts/kart-izin-ver-e2e.mts
//   EKRAN=<klasör> verilirse ekran görüntüleri oraya yazılır.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { WebSocketServer } from "ws";
import { openDatabase, setTeamActivity } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";

const base = process.env.WS_URL ?? "http://127.0.0.1:4231";
const wsPort = Number(new URL(base).port) + 1;
if (wsPort === 4101 || base.includes(":4100")) throw new Error("Canlı porta bağlanılmaz");
const dbYolu = process.env.DB_PATH;
if (!dbYolu || /\\veri\\workspace\.db$/i.test(dbYolu)) throw new Error("Geçici DB_PATH verin");
const ekran = process.env.EKRAN;
if (ekran) mkdirSync(ekran, { recursive: true });

const ROL = "calisan5";
const zaman = new Date().toISOString();
const { db } = openDatabase({ path: dbYolu, migrationsFolder: defaultMigrationsFolder() });
const SECENEKLER = [
  { no: 1, metin: "Yes" },
  { no: 2, metin: "Yes, and don't ask again for npm install commands" },
  { no: 3, metin: "No, and tell Claude what to do differently" },
];
const izinYaz = (z: string, secenekler = SECENEKLER) =>
  setTeamActivity(db, {
    guncellendi: new Date().toISOString(),
    uyeler: {
      [ROL]: {
        acik: true,
        eylem: {
          tur: "onay",
          zaman: z,
          bekleyen: {
            tur: "izin",
            baslik: "Bash command",
            govde: ["npm install --save-dev vitest"],
            soru: "Do you want to proceed?",
            secenekler,
          },
        },
      },
    },
  } as never);
izinYaz(zaman);

// rol → gelen tuşlar
const girdiler = new Map<string, string[]>();
const wss = new WebSocketServer({ host: "127.0.0.1", port: wsPort });
wss.on("connection", (ws, req) => {
  const rol = /^\/terminal\/([a-z0-9-]+)/.exec(req.url ?? "")?.[1];
  if (!rol) return;
  ws.send(JSON.stringify({ t: "boyut", c: 110, r: 24 }));
  ws.send(JSON.stringify({ t: "o", d: `${rol} hazır.\r\n> ` }));
  ws.send(JSON.stringify({ t: "durum", acik: true }));
  ws.on("message", (raw) => {
    const m = JSON.parse(String(raw)) as { t: string; d?: string };
    if (m.t === "i" && m.d) (girdiler.get(rol) ?? girdiler.set(rol, []).get(rol)!).push(m.d);
  });
});

const browser = await chromium.launch({ channel: "msedge", headless: true });
let hata = 0;
const kontrol = (ad: string, kosul: boolean, ayrinti?: string) => {
  console.log(`${kosul ? "✓" : "✗"} ${ad}${ayrinti ? ` (${ayrinti})` : ""}`);
  if (!kosul) hata++;
};
const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

try {
  const page = await (
    await browser.newContext({ viewport: { width: 1366, height: 768 } })
  ).newPage();
  const cevaplar: { govde: unknown; durum: number }[] = [];
  page.on("response", async (r) => {
    if (r.url().endsWith("/api/toplanti/cevap"))
      cevaplar.push({ govde: r.request().postDataJSON(), durum: r.status() });
  });
  await page.goto(base, { waitUntil: "domcontentloaded" });
  const kart = page.locator(`section[data-terminal-pane="${ROL}"]`);
  const izinVer = kart.locator('button[data-kart-secenek-tur="evet"]');
  await izinVer.waitFor({ timeout: 90_000 });
  await bekle(800);
  const etiketler = await kart.locator("button[data-kart-secenek]").allInnerTexts();
  kontrol(
    "kartta yalnız İzin ver ve Reddet",
    etiketler.join("|") === "İzin ver|Reddet",
    etiketler.join("|"),
  );
  kontrol(
    "Ayrıntı ayrı öğe",
    // Yan dizilimde Ayrıntı sorunun yanındaki ok düğmesidir (yazısız, 2026-11-25).
    (await kart.locator("button[data-kart-yanitla]").getAttribute("aria-label")) === "Ayrıntı",
  );
  if (ekran) await kart.screenshot({ path: join(ekran, "1-kart-izin-bekliyor.png") });

  await izinVer.click();
  await kart.locator("[data-kart-sonuc]").waitFor({ timeout: 3000 });
  const sonuc = await kart.locator("[data-kart-sonuc]").innerText();
  kontrol("tıklayınca hemen 'İzin verildi'", sonuc.trim() === "İzin verildi", sonuc);
  kontrol("ayrıntı penceresi açılmadı", !(await page.locator("dialog[open]").count()));
  kontrol("terminal büyümedi", !(await page.locator("section.kart-buyu").count()));
  for (let i = 0; i < 40 && !(girdiler.get(ROL)?.length && cevaplar.length); i++) await bekle(150);
  await bekle(600);
  kontrol(
    "terminale yalnız tek seferlik '1' gitti",
    JSON.stringify(girdiler.get(ROL)) === '["1"]',
    JSON.stringify(girdiler.get(ROL)),
  );
  kontrol(
    "paneldeki yolla aynı çağrı",
    cevaplar.length === 1 &&
      cevaplar[0]!.durum === 200 &&
      JSON.stringify(cevaplar[0]!.govde) ===
        JSON.stringify({ tur: "izin", rol: ROL, zaman, secim: 1 }),
    JSON.stringify(cevaplar),
  );
  if (ekran) await kart.screenshot({ path: join(ekran, "2-kart-izin-verildi.png") });

  // İkinci istem: Ayrıntı pencereyi açar (tam istem ve kalıcı seçenekler orada).
  const zaman2 = new Date(Date.now() + 1000).toISOString();
  izinYaz(zaman2);
  await page.reload({ waitUntil: "domcontentloaded" });
  await izinVer.waitFor({ timeout: 60_000 });
  await kart.locator("button[data-kart-yanitla]").click();
  await page.locator("dialog[open]").waitFor({ timeout: 3000 });
  const pencere = await page.locator("dialog[open]").innerText();
  kontrol(
    "Ayrıntı tam kartı açar",
    pencere.includes("npm install") && pencere.includes("İzin ver"),
  );
  if (ekran) await page.screenshot({ path: join(ekran, "3-ayrinti-penceresi.png") });
  await page.keyboard.press("Escape");
  await bekle(300);

  // Sunucu reddederse kartta kısa hata, düğmeler geri gelir.
  await page.route("**/api/toplanti/cevap", (r) =>
    r.fulfill({
      status: 409,
      contentType: "application/json",
      body: '{"error":"Bu istek artık beklemiyor"}',
    }),
  );
  await izinVer.click();
  await kart.locator("[data-kart-hata]").waitFor({ timeout: 3000 });
  const hataMetni = await kart.locator("[data-kart-hata]").innerText();
  kontrol("hata kartta görünür", hataMetni.includes("Bu istek artık beklemiyor"), hataMetni);
  kontrol("hatadan sonra düğme geri geldi", (await izinVer.count()) === 1);
  if (ekran) await kart.screenshot({ path: join(ekran, "4-kart-hata.png") });

  // Tek seferlik "Yes" çıkarılamayan istem (2026-12-03): tek başına Reddet kalmaz, kart terminale yollar.
  await page.unroute("**/api/toplanti/cevap");
  izinYaz(new Date(Date.now() + 2000).toISOString(), [
    { no: 1, metin: "Yes, try it" },
    { no: 2, metin: "Not now" },
  ]);
  await page.reload({ waitUntil: "domcontentloaded" });
  const terminalde = kart.locator("button[data-kart-terminal]");
  await terminalde.waitFor({ timeout: 60_000 });
  kontrol(
    "İzin ver çıkarılamayınca seçenek düğmesi yok (tek başına Reddet yok)",
    (await kart.locator("button[data-kart-secenek]").count()) === 0,
  );
  kontrol("düğme 'Terminalde aç'", (await terminalde.innerText()).trim() === "Terminalde aç");
  if (ekran) await kart.screenshot({ path: join(ekran, "5-kart-terminalde-ac.png") });
  await terminalde.click();
  await page.locator("section.kart-buyu").waitFor({ timeout: 3000 });
  kontrol(
    "Terminalde aç terminali büyütür",
    (await page.locator("section.kart-buyu").count()) === 1,
  );
  kontrol(
    "ayrıntı penceresi açılmadı (terminal yolu)",
    !(await page.locator("dialog[open]").count()),
  );
} finally {
  await browser.close();
  wss.close();
}
console.log(hata ? `${hata} denetim başarısız` : "Tüm denetimler geçti");
process.exit(hata ? 1 : 0);
