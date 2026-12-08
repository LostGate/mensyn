// Uçtan uca: koordinatörün verdiği işte çalışanın sorusu kullanıcıya kart açmaz, koordinatöre gider
// (2026-12-07). Canlı ekibe dokunulmaz: geçici veritabanı, ayrı WEB_PORT, sahte terminal sunucusu
// (WS_URL portunun bir fazlası, bu betik açar; gelen tuşları kaydeder).
// Zincir: çalışan dökümü (koordinatör mesajı → AskUserQuestion) → sessionSummary → memberAction →
// ekip etkinliği (DB) → web sayfası (ekip kartında cevap düğmesi yok) · farkındalık döngüsü →
// koordinatöre bildirim · `team answer` komutu → /api/meeting/answer → çalışan terminaline tuş.
// Karşılaştırma: kullanıcının doğrudan işinde aynı soru kartta cevap düğmeleriyle görünür.
// Kullanım (sistem kökünden):
//   1) DB_PATH=<geçici>/ws.db WORKSPACE_ROOT=<geçici> (içinde veri klasörü) WEB_PORT=4271 node apps/web/scripts/calistir.mjs dev
//   2) DB_PATH=<aynı> WS_URL=http://127.0.0.1:4271 npx tsx apps/web/scripts/calisan-sorusu-e2e.mts
//   EKRAN=<klasör> verilirse ekran görüntüleri oraya yazılır.
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { WebSocketServer } from "ws";
import {
  openDatabase,
  setTeamActivity,
  meetingPending,
  writeSetting,
  type TeamAction,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { sessionSummary, memberAction } from "../../coordinator/src/team/activity";
import { AwarenessLoop } from "../../coordinator/src/team/awareness-run";

const base = process.env.WS_URL ?? "http://127.0.0.1:4271";
const webPort = Number(new URL(base).port);
const wsPort = webPort + 1;
if (wsPort === 4101 || webPort === 4100) throw new Error("Canlı porta bağlanılmaz");
const dbPath = process.env.DB_PATH;
if (!dbPath || /\\(veri|data)\\workspace\.db$/i.test(dbPath))
  throw new Error("Geçici DB_PATH verin");
const shots = process.env.EKRAN;
if (shots) mkdirSync(shots, { recursive: true });

const ROLE = "calisan5";
const { db } = openDatabase({ path: dbPath, migrationsFolder: defaultMigrationsFolder() });
const t = (s: number) => new Date(Date.now() - 60_000 + s * 1000).toISOString();
const j = (o: object) => JSON.stringify(o);
const ASK = {
  questions: [
    {
      question: "Başlık İngilizce mi kalsın, Türkçe mi olsun?",
      header: "Başlık",
      multiSelect: false,
      options: [
        { label: "İngilizce", description: "Uluslararası okur" },
        { label: "Türkçe", description: "Yerel okur" },
      ],
    },
  ],
};
const transcript = (first: string) => [
  first,
  j({
    type: "assistant",
    timestamp: t(5),
    message: {
      id: "m1",
      content: [{ type: "tool_use", id: "q1", name: "AskUserQuestion", input: ASK }],
      stop_reason: "tool_use",
    },
  }),
];
const coordinatorMsg = j({
  type: "user",
  timestamp: t(0),
  isMeta: true,
  message: {
    content:
      'Another Claude session sent a message:\n<cross-session-message from="uds:x" from-name="koordinator-workspace" from-mode="prompting">\n[workspace] [#999] duyuru taslağını yaz\n</cross-session-message>',
  },
});
const userMsg = j({ type: "user", timestamp: t(0), message: { content: "duyuru taslağını yaz" } });
const actionOf = (first: string) =>
  memberAction(sessionSummary(transcript(first)), { open: true, approvalTime: null }, Date.now())!;
const writeActivity = (action: TeamAction) =>
  setTeamActivity(db, {
    updated: new Date().toISOString(),
    members: { [ROLE]: { open: true, running: false, action } },
  } as never);

let failed = 0;
const check = (name: string, ok: boolean, detail?: string) => {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failed++;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Sahte terminal sunucusu: rol → gelen tuşlar.
const inputs = new Map<string, string[]>();
const wss = new WebSocketServer({ host: "127.0.0.1", port: wsPort });
wss.on("connection", (ws, req) => {
  const role = /^\/terminal\/([a-z0-9-]+)/.exec(req.url ?? "")?.[1];
  if (!role) return;
  ws.send(JSON.stringify({ t: "boyut", c: 110, r: 24 }));
  ws.send(JSON.stringify({ t: "o", d: `${role} hazır.\r\n> ` }));
  ws.send(JSON.stringify({ t: "durum", acik: true }));
  ws.on("message", (raw) => {
    const m = JSON.parse(String(raw)) as { t: string; d?: string };
    if (m.t === "i" && m.d) (inputs.get(role) ?? inputs.set(role, []).get(role)!).push(m.d);
  });
});

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  // 1) Koordinatörün işi: soru koordinatöre yönlenir.
  const routed = actionOf(coordinatorMsg);
  check(
    "dökümden yönlendirme: koordinator-workspace",
    routed.routedTo === "koordinator-workspace",
    j(routed),
  );
  writeActivity(routed);
  check(
    "kullanıcının bekleyen listesinde yok",
    !meetingPending(db).some((b) => b.sender.id === ROLE),
  );

  const page = await (
    await browser.newContext({ viewport: { width: 1366, height: 768 } })
  ).newPage();
  await page.goto(base, { waitUntil: "domcontentloaded", timeout: 240_000 });
  // Taze kurulumda karşılama ekranı kartları örter: tamamlandı işaretlenir (geçici WORKSPACE_ROOT'a
  // yazar; <kök>\veri klasörü olmalı), olmazsa düğmeyle atlanır.
  await fetch(`${base}/api/setup`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ onboardingDone: true }),
  }).catch(() => {});
  await page.reload({ waitUntil: "domcontentloaded" });
  const skip = page.getByText(/Skip setup|Kurulumu atla/);
  await skip
    .first()
    .waitFor({ timeout: 15_000 })
    .catch(() => {});
  if (await skip.count()) await skip.first().click();
  const card = page.locator(`section[data-terminal-pane="${ROLE}"]`);
  await card.waitFor({ timeout: 120_000 });
  await wait(4000);
  check(
    "ekip kartında cevap düğmesi yok",
    (await card.locator("button[data-kart-secenek]").count()) === 0,
  );
  const cardText = await card.innerText();
  check(
    "kartta koordinatörü bekliyor yazıyor",
    /coordinator's answer|Koordinatörün cevabını/i.test(cardText),
    cardText.split("\n").slice(0, 4).join(" | "),
  );
  // Üst satırdaki durum etiketi kart içinde kalıyor mu (kesilmiyor): 1366 ve 1920, EN ve TR.
  for (const lang of ["en", "tr"] as const) {
    writeSetting(db, "ui_language", lang);
    for (const [w, h] of [
      [1366, 768],
      [1920, 1080],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      // Etkinlik 30 sn'den eskiyse sayfa durumu bilinmiyor sayar: her yenilemede tazelenir.
      writeActivity(routed);
      await page.reload({ waitUntil: "domcontentloaded" });
      await card.waitFor({ timeout: 60_000 });
      await wait(2500);
      await card.scrollIntoViewIfNeeded();
      const m = await card.evaluate((el) => {
        const s = el.querySelector("span.animate-rozet");
        const c = el.getBoundingClientRect();
        const r = s?.getBoundingClientRect();
        return { text: s?.textContent ?? "", right: r?.right ?? 0, cardRight: c.right };
      });
      check(
        `${lang} ${w}: üst etiket kesilmiyor`,
        /^(Awaiting coordinator|Koordinatörü bekliyor)$/.test(m.text) && m.right <= m.cardRight - 4,
        `"${m.text}" sağ ${Math.round(m.right)} / kart ${Math.round(m.cardRight)}`,
      );
      if (shots)
        await card.screenshot({ path: join(shots, `1-koordinatore-yonlendi-${lang}-${w}.png`) });
    }
  }
  writeSetting(db, "ui_language", "en");
  await page.setViewportSize({ width: 1366, height: 768 });

  // 2) Farkındalık döngüsü: koordinatöre hemen bildirim.
  const notices: { project: string | null; text: string }[] = [];
  let members = [{ id: ROLE, open: true, busy: true, lastOutputAt: Date.now() }] as never[];
  const loop = new AwarenessLoop({
    dosya: join(mkdtempSync(join(tmpdir(), "calisan-sorusu-")), "farkindalik.json"),
    roles: [{ id: ROLE, label: "Bolt" }],
    bagli: () => true,
    members: () => members,
    memberMessages: () => [],
    ledger: () => [
      { role: ROLE, status: "calisiyor", updatedAt: Date.now(), no: 999, givenAt: Date.now() },
    ],
    oturumlar: () => [],
    notify: (project, text) => (notices.push({ project, text }), true),
    guncelleme: () => null,
    depolar: () => [],
    log: { warn: () => {}, error: () => {} },
  });
  loop.tick();
  members = [
    { id: ROLE, open: true, busy: false, lastOutputAt: Date.now(), action: routed },
  ] as never[];
  loop.tick();
  check(
    "koordinatöre tek bildirim, workspace oturumuna",
    notices.length === 1 && notices[0]!.project === "workspace",
    j(notices.map((n) => n.project)),
  );
  const notice = notices[0]?.text ?? "";
  check(
    "bildirimde görev no, soru ve seçenekler",
    /\[#999\]/.test(notice) &&
      notice.includes("Başlık İngilizce mi") &&
      notice.includes("2. Türkçe"),
    notice.split("\n")[1],
  );
  console.log(
    notice
      .split("\n")
      .map((l) => `    ${l}`)
      .join("\n"),
  );

  // 3) Koordinatör cevaplar: `team answer calisan5 2` → terminale "2".
  // Asenkron: sahte terminal sunucusu bu süreçte; senkron çağrı onu kilitlerdi.
  const out = await new Promise<string>((resolve) =>
    execFile(
      process.execPath,
      ["--import", "tsx", "apps/coordinator/src/cli/team.ts", "answer", ROLE, "2"],
      { env: { ...process.env, DB_PATH: dbPath, WEB_PORT: String(webPort) }, encoding: "utf8" },
      (_err, stdout, stderr) => resolve(`${stdout}${stderr}`),
    ),
  );
  for (let i = 0; i < 40 && !inputs.get(ROLE)?.length; i++) await wait(150);
  await wait(600);
  check("team answer: cevap iletildi", out.includes("answer delivered"), out.trim());
  check(
    "çalışan terminaline '2' gitti",
    j(inputs.get(ROLE) ?? []) === '["2"]',
    j(inputs.get(ROLE) ?? []),
  );

  // 4) Karşılaştırma: kullanıcının doğrudan işi → kart kullanıcıya.
  const own = actionOf(userMsg);
  check("kullanıcının işi: yönlendirme yok", own.routedTo === undefined);
  writeActivity(own);
  check(
    "kullanıcının bekleyen listesinde var",
    meetingPending(db).some((b) => b.sender.id === ROLE),
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await card.locator("button[data-kart-secenek]").first().waitFor({ timeout: 60_000 });
  check(
    "ekip kartında cevap düğmeleri var",
    (await card.locator("button[data-kart-secenek]").count()) > 0,
  );
  if (shots) await card.screenshot({ path: join(shots, "2-kullaniciya-kart.png") });
} finally {
  await browser.close();
  wss.close();
}
console.log(failed ? `${failed} kontrol başarısız` : "hepsi geçti");
process.exit(failed ? 1 : 0);
