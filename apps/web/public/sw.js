// Workspace servis çalışanı:
// 1) Anlık bildirimleri gösterir, tıklanınca ilgili sayfayı açar.
// 2) Sunucuya ulaşılamayınca (bilgisayar kapalı, bağlantı yok) boş tarayıcı hatası yerine
//    "bağlantı yok" kabuğunu (cevrimdisi.html) gösterir. Sayfalar önbelleğe alınmaz: içerik hep canlıdır.
const KABUK = "ws-kabuk-v1";
const CEVRIMDISI = "/cevrimdisi.html";
// ?v: lib/simge.ts ile aynı; rozet tek renk (Android yalnız saydamlığı kullanır).
const IKON = "/ikon-192.png?v=20261207";
const ROZET = "/bildirim-rozeti.png?v=20261207";
// Sunucu bu sürede cevap vermezse kabuk gösterilir (kapalı bilgisayarda istek dakikalarca asılı kalır).
const SAYFA_SURESI_MS = 8000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(KABUK)
      .then((c) => c.addAll([CEVRIMDISI, IKON]))
      // Önbellek kurulamazsa bildirimler yine çalışsın.
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((adlar) =>
        Promise.all(
          adlar
            .filter((a) => a.startsWith("ws-kabuk-") && a !== KABUK)
            .map((a) => caches.delete(a)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function kabuk() {
  const c = await caches.open(KABUK);
  return (
    (await c.match(CEVRIMDISI)) ||
    new Response("Mensyn'e ulaşılamıyor.", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8" },
    })
  );
}

async function sayfa(request) {
  const kontrol = new AbortController();
  const sure = setTimeout(() => kontrol.abort(), SAYFA_SURESI_MS);
  try {
    const cevap = await fetch(request, { signal: kontrol.signal });
    // Tailscale ayakta ama web sunucusu kapalı: 502/503/504.
    if (cevap.status >= 502 && cevap.status <= 504) return kabuk();
    return cevap;
  } catch {
    return kabuk();
  } finally {
    clearTimeout(sure);
  }
}

self.addEventListener("fetch", (event) => {
  const istek = event.request;
  // Yalnız sayfa gezinmeleri; API, akış (SSE) ve dosyalar tarayıcıya bırakılır.
  if (istek.mode !== "navigate" || istek.method !== "GET") return;
  event.respondWith(sayfa(istek));
});

// Safari (iPhone/iPad/Mac) her push için görünür bildirim ister; göstermeyen aboneliği birkaç
// sessiz push'tan sonra iptal eder. Diğer tarayıcılarda uygulama öndeyken bildirim gösterilmez
// (mesaj zaten sohbette).
const SAFARI =
  /Safari\//.test(self.navigator.userAgent) && !/Chrom(e|ium)\//.test(self.navigator.userAgent);

self.addEventListener("push", (event) => {
  let data = { title: "Mensyn", body: "", url: "/", tag: "ws" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    // düz metin gelirse gövde olarak göster
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      if (!SAFARI && wins.some((w) => w.visibilityState === "visible" && w.focused)) return;
      return self.registration.showNotification(data.title, {
        body: data.body,
        tag: data.tag,
        icon: IKON,
        badge: ROZET,
        data: { url: data.url },
      });
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (wins) => {
      const win = wins.find((w) => "focus" in w);
      if (!win) return self.clients.openWindow(url);
      // Açık uygulama: sayfa yeniden yüklenmeden gezinsin (pwa-kaydi.tsx dinler); olmazsa navigate.
      try {
        await win.focus();
      } catch {
        // iOS bazı durumlarda odak vermez; gezinme yine denenir.
      }
      win.postMessage({ tip: "git", url });
    }),
  );
});

// Abonelik tarayıcı tarafından yenilenirse (iOS'ta olur) sunucuya yeni adres bildirilir.
self.addEventListener("pushsubscriptionchange", (event) => {
  const eski = event.oldSubscription;
  const secenek = eski && eski.options;
  if (!secenek || !secenek.applicationServerKey) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey: secenek.applicationServerKey })
      .then((yeni) =>
        fetch("/api/bildirim/abone", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...yeni.toJSON(), label: "Yenilenen abonelik" }),
        }),
      )
      .catch(() => undefined),
  );
});
