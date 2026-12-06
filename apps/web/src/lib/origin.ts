// Aynı köken denetimi: tarayıcının Origin'i, isteğin geldiği Host ile aynı olmalı (başka sitelerin
// localhost'a istek atmasını engeller). request.url'e bakılmaz: Next onu sunucunun kendi adresinden
// kurar (127.0.0.1 yerine localhost, tailnet üzerinden gelince iç adres) ve gerçek istekle uyuşmaz.
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // tarayıcı dışı (curl) ya da aynı köken GET
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}
