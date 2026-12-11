// Uçtan uca: /api/canli akışı. (1) Kenar çubuğundaki Onaylar rozeti sayfa yenilemeden güncellenir: kart
// açılınca artar, kapanınca (reddedilince) azalır; canlı yenileme (LiveUpdates) olmayan sayfalarda da.
// (2) Plan kullanımı: koordinatör yeni anlık görüntü yazınca ana ekrandaki "Oturum %x · Hafta %y"
// satırı ve Kullanım sayfası tıklamadan güncellenir.
// Sunucu DENEME veritabanıyla çalışmalı (test kart açar/kapatır). Sistemdeki Edge (headless).
// Kullanım: WS_URL=http://127.0.0.1:4123 DB_PATH=<deneme.db> node --import tsx apps/web/scripts/canli-akis-e2e.mjs
import { chromium } from "playwright-core";
import { onayAc, onayKararVer, openDatabase, writeSetting } from "@workspace/db";
import { USAGE_SNAPSHOT_KEY } from "@workspace/shared";

const base = process.env.WS_URL ?? "http://127.0.0.1:4123";
if (!process.env.DB_PATH || /workspace\.db$/i.test(process.env.DB_PATH))
  throw new Error("DB_PATH deneme veritabanı olmalı (canlı workspace.db değil).");
const { db, sqlite } = openDatabase({ path: process.env.DB_PATH });

const browser = await chromium.launch({ channel: "msedge", headless: true });
let hata = 0;
const kontrol = (ad, kosul, ayrinti) => {
  console.log(`${kosul ? "✓" : "✗"} ${ad}${ayrinti ? ` (${ayrinti})` : ""}`);
  if (!kosul) hata++;
};
/** Masaüstü kenar çubuğundaki rozet değeri (yoksa 0). */
const rozet = (page) =>
  page.evaluate(() => {
    const e = [...document.querySelectorAll("aside [data-toplanti-rozeti]")].find(
      (x) => x.getClientRects().length,
    );
    return e ? Number(e.getAttribute("data-toplanti-rozeti")) : 0;
  });
const bekleRozet = async (page, beklenen) => {
  const t = Date.now();
  while (Date.now() - t < 6000) {
    if ((await rozet(page)) === beklenen) return Date.now() - t;
    await page.waitForTimeout(100);
  }
  return null;
};

try {
  const page = await (
    await browser.newContext({ viewport: { width: 1366, height: 768 } })
  ).newPage();
  for (const yol of ["/dosyalar", "/kullanim"]) {
    await page.goto(`${base}${yol}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("aside", { timeout: 60_000 });
    await page.waitForTimeout(1500); // SSE bağlansın
    const once = await rozet(page);
    await page.evaluate(() => (window.__rozetE2e = 1));
    const kart = onayAc(db, {
      baslik: `e2e rozet ${yol}`,
      ozet: "Uçtan uca rozet testi",
      risk: 1,
      eylem: "bilgi",
      rol: "calisan2",
    });
    const sure = await bekleRozet(page, once + 1);
    kontrol(
      `${yol}: kart açılınca rozet yenilemesiz artar`,
      sure !== null,
      `${once} → ${await rozet(page)}, ${sure} ms`,
    );
    onayKararVer(db, kart.id, "reddet", "e2e testi");
    const sure2 = await bekleRozet(page, once);
    kontrol(
      `${yol}: kart kapanınca rozet azalır`,
      sure2 !== null,
      `${await rozet(page)}, ${sure2} ms`,
    );
    kontrol(`${yol}: sayfa yeniden yüklenmedi`, await page.evaluate(() => window.__rozetE2e === 1));
  }

  // Kullanım: anlık görüntüyü yaz (koordinatörün yaptığı gibi), satır yenilemesiz değişsin.
  const kullanimYaz = (oturum, hafta) => {
    const value = JSON.stringify({
      fetchedAt: new Date().toISOString(),
      subscription: "max",
      session: { utilization: oturum, resetsAt: new Date(Date.now() + 3 * 3600_000).toISOString() },
      week: { utilization: hafta, resetsAt: new Date(Date.now() + 5 * 86400_000).toISOString() },
    });
    writeSetting(db, USAGE_SNAPSHOT_KEY, value);
  };
  kullanimYaz(11, 22);
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-kullanim-satiri]", { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => (window.__rozetE2e = 1));
  kullanimYaz(57, 83);
  const satir = () =>
    page.evaluate(() =>
      document.querySelector("[data-kullanim-satiri]")?.getAttribute("data-kullanim-satiri"),
    );
  let t0 = Date.now();
  while (Date.now() - t0 < 6000 && (await satir()) !== "57/83") await page.waitForTimeout(100);
  kontrol(
    "ana ekran: kullanım satırı tıklamadan güncellenir",
    (await satir()) === "57/83",
    `${await satir()}, ${Date.now() - t0} ms`,
  );
  kontrol(
    "ana ekran: sayfa yeniden yüklenmedi",
    await page.evaluate(() => window.__rozetE2e === 1),
  );

  await page.goto(`${base}/kullanim`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("aside", { timeout: 60_000 });
  await page.waitForTimeout(1500);
  kullanimYaz(64, 71);
  t0 = Date.now();
  const icerik = () => page.evaluate(() => document.body.innerText);
  while (Date.now() - t0 < 8000 && !/%s?64|64s?%/.test(await icerik()))
    await page.waitForTimeout(150);
  kontrol(
    "Kullanım sayfası: yeni yüzde tıklamadan görünür",
    /%s?64|64s?%/.test(await icerik()),
    `${Date.now() - t0} ms`,
  );
} finally {
  await browser.close();
  sqlite.close();
}
process.exit(hata ? 1 : 0);
