// Uçtan uca: terminal çıktısındaki komutların yanında ▶ Çalıştır çıkar; tıklanınca komut o
// terminale `!` + komut + ayrı Enter olarak gider. Tehlikeli komut onay ister (iptal → hiçbir şey
// gitmez). Terminal sunucusu sahtedir: WS_URL portunun bir fazlasında bu betik açar, gelen girdiyi
// kaydeder; canlı ekibe dokunulmaz. Sistemdeki Edge kullanılır (headless).
// Kullanım: WS_URL=http://127.0.0.1:4113 node apps/web/scripts/komut-calistir-e2e.mjs
//   (önce: WEB_PORT=4113 npm run dev -w apps/web; 4114 boş olmalı)
import { chromium } from "playwright-core";
import { WebSocketServer } from "ws";

const base = process.env.WS_URL ?? "http://127.0.0.1:4113";
const wsPort = Number(new URL(base).port) + 1;
const ROL = "calisan3";

const KOD = "\x1b[38;2;177;185;249m";
const SON = "\x1b[39m";
export const ORNEK_CIKTI = [
  `${"\x1b[38;2;250;249;245m"}●${SON} Giriş sizde: istemde ${KOD}! gcloud auth login${SON} yazın.`,
  "",
  "  Ardından derleme:",
  "",
  "  npm run build",
  "",
  `  Yayın için ${KOD}! git push origin main${SON} gerekiyor (onayınızla).`,
  "",
  "> ",
].join("\r\n");

// role → gelen girdiler
const girdiler = new Map();
const wss = new WebSocketServer({ host: "127.0.0.1", port: wsPort });
wss.on("connection", (ws, req) => {
  const rol = /^\/terminal\/([a-z0-9-]+)$/.exec(req.url ?? "")?.[1];
  if (!rol) return;
  ws.send(JSON.stringify({ t: "boyut", c: 110, r: 24 }));
  ws.send(JSON.stringify({ t: "o", d: rol === ROL ? ORNEK_CIKTI : `${rol} hazır.\r\n> ` }));
  ws.send(JSON.stringify({ t: "durum", acik: true }));
  ws.on("message", (raw) => {
    const m = JSON.parse(String(raw));
    if (m.t === "i") (girdiler.get(rol) ?? girdiler.set(rol, []).get(rol)).push(m.d);
  });
});

const browser = await chromium.launch({ channel: "msedge", headless: true });
let hata = 0;
const kontrol = (ad, kosul, ayrinti) => {
  console.log(`${kosul ? "✓" : "✗"} ${ad}${ayrinti ? ` (${ayrinti})` : ""}`);
  if (!kosul) hata++;
};
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const page = await (
    await browser.newContext({ viewport: { width: 1366, height: 768 } })
  ).newPage();
  await page.goto(base, { waitUntil: "domcontentloaded" });
  const bolme = page.locator(`section[data-terminal-pane="${ROL}"]`);
  const dugme = (k) => bolme.locator(`button[data-komut-calistir="${k}"]`);
  await dugme("! gcloud auth login").waitFor({ timeout: 60_000 });

  const komutlar = await bolme
    .locator("button[data-komut-calistir]")
    .evaluateAll((d) => d.map((b) => b.getAttribute("data-komut-calistir")));
  kontrol(
    "üç komutun düğmesi var, giriş satırında yok",
    JSON.stringify(komutlar) ===
      JSON.stringify(["! gcloud auth login", "! npm run build", "! git push origin main"]),
    komutlar.join(" | "),
  );

  // Düğme metnin üstüne binmez: satır sonundan sonra, bölmenin içinde.
  const kutu = await bolme.boundingBox();
  const db = await dugme("! gcloud auth login").boundingBox();
  kontrol(
    "düğme bölmenin içinde",
    db && kutu && db.x >= kutu.x && db.x + db.width <= kutu.x + kutu.width + 0.5,
  );

  // 1) Tek tık: `!`, komut, ayrı Enter
  let dialog = 0;
  page.on("dialog", (d) => {
    dialog++;
    void (dialog === 1 ? d.dismiss() : d.accept());
  });
  await dugme("! gcloud auth login").click();
  await bekle(1200);
  kontrol(
    "güvenli komut onaysız gönderildi: ! → komut → Enter",
    JSON.stringify(girdiler.get(ROL)) === JSON.stringify(["!", "gcloud auth login", "\r"]),
    JSON.stringify(girdiler.get(ROL)),
  );
  kontrol("onay sorulmadı", dialog === 0);
  kontrol(
    "başka terminale gitmedi",
    [...girdiler.keys()].every((r) => r === ROL),
  );

  // 2) Kod bloğundaki komut da `!` ile gider
  girdiler.set(ROL, []);
  await dugme("! npm run build").click();
  await bekle(1200);
  kontrol(
    "kod bloğu komutu `!` ile gönderildi",
    JSON.stringify(girdiler.get(ROL)) === JSON.stringify(["!", "npm run build", "\r"]),
  );

  // 3) Tehlikeli: iptal → hiçbir şey gitmez; onay → gider
  girdiler.set(ROL, []);
  await dugme("! git push origin main").click();
  await bekle(1200);
  kontrol("tehlikeli komut onay istedi", dialog === 1);
  kontrol("iptalde hiçbir şey gönderilmedi", girdiler.get(ROL).length === 0);
  await dugme("! git push origin main").click();
  await bekle(1200);
  kontrol(
    "onaylanınca gönderildi",
    dialog === 2 &&
      JSON.stringify(girdiler.get(ROL)) === JSON.stringify(["!", "git push origin main", "\r"]),
  );
} finally {
  await browser.close();
  wss.close();
}
console.log(hata ? `${hata} kontrol başarısız` : "Tüm kontroller geçti");
process.exit(hata ? 1 : 0);
