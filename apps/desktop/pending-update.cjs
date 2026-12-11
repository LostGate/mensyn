// Ertelenmiş masaüstü güncellemesi (scripts/deps-install.ps1): electron sürümü değişen bir güncelleme,
// uygulama açıkken dosyaları kilitli olduğu için electron'u kuramaz; servisler güncellenir, bu adım
// `scripts/.desktop-pending.json` kaydıyla ertelenir. Uygulama kapanırken kayıt varsa
// `scripts/desktop-deps.ps1` gizli konsolda başlatılır: süreç kapanınca kurulumu tamamlar, bir sonraki
// açılış yeni sürümle olur. Uygulama kendiliğinden kapanmaz ya da yeniden açılmaz.
const { join } = require("node:path");

const PENDING_FILE = join("scripts", ".desktop-pending.json");

/** Kapanışta çalıştırılacak komut; bekleyen adım yoksa (ya da uzak kipte) null. */
function pendingUpdateCommand({ root, exists, pid, remote = false, platform = process.platform }) {
  if (remote || platform !== "win32") return null;
  if (!exists(join(root, PENDING_FILE))) return null;
  const script = join(root, "scripts", "desktop-deps.ps1");
  if (!exists(script)) return null;
  return {
    file: "powershell.exe",
    args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-WaitPid", String(pid)],
    // detached KULLANMA: konsolsuz powershell 5.1 hiçbir şey yapmadan çıkıyor (main.cjs ensureServices).
    options: { cwd: root, stdio: "ignore", windowsHide: true },
  };
}

/** Kapanışta bir kez çağrılır; komut başlatıldıysa true. */
function runPendingUpdate({ root, exists, spawn, pid, remote }) {
  const command = pendingUpdateCommand({ root, exists, pid, remote });
  if (!command) return false;
  try {
    // windowsHide çağrı yerinde açık yazılır (windows-hide.test.ts).
    spawn(command.file, command.args, { ...command.options, windowsHide: true }).unref();
    return true;
  } catch {
    return false; // kayıt durur: bir sonraki kapanışta ya da soğuk başlangıçta yeniden denenir
  }
}

module.exports = { PENDING_FILE, pendingUpdateCommand, runPendingUpdate };
