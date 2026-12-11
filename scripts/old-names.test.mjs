// Eski betik adları (2026-12-04 İngilizceye geçiş): Görev Zamanlayıcı, kısayollar, eski koordinatör ve
// güncelleme ortasındaki betikler eski yolu ve eski parametre adlarını kullanabilir; ikisi de çalışmalı.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = import.meta.dirname;
const PS = [
  ["baslat.ps1", "start.ps1"],
  ["durdur.ps1", "stop.ps1"],
  ["guncelle.ps1", "update.ps1"],
  ["canli-guncelle.ps1", "live-update.ps1"],
  ["gorunur-pencereler.ps1", "visible-windows.ps1"],
  ["masaustu-istemci.ps1", "desktop-client.ps1"],
  ["masaustu-kisayol.ps1", "desktop-shortcut.ps1"],
  ["otomatik-baslatma.ps1", "autostart.ps1"],
  ["simge-onbellek-yenile.ps1", "refresh-icon-cache.ps1"],
  ["tailscale-erisim.ps1", "tailscale-access.ps1"],
  ["uyku-engelle.ps1", "prevent-sleep.ps1"],
  ["web-derleme.ps1", "web-build.ps1"],
  ["laptop/laptop-kur.ps1", "laptop/laptop-setup.ps1"],
  ["laptop/son-senkron.ps1", "laptop/final-sync.ps1"],
  ["temiz-kurulum/paket/guncelle.ps1", "temiz-kurulum/paket/update.ps1"],
  ["temiz-kurulum/paket/kur.ps1", "temiz-kurulum/paket/install.ps1"],
];
const JS = [
  ["test-yuvasi.mjs", "test-slot.mjs"],
  ["typecheck-paralel.mjs", "typecheck-parallel.mjs"],
  ["guncelleme-kaydet.mjs", "record-update.mjs"],
  ["ekip-kontrol.mts", "team-check.mts"],
  ["ayri-baslat.mts", "detached-start.mts"],
];

// Yalnız sahibin makinesine ait betikler (laptop/, masaüstü istemcisi) açık kaynak kopyasında hiç yok:
// sarmalayıcı da hedef de yoksa çift atlanır; biri varsa ikisi de olmalı.
const shipped = (/** @type {string[][]} */ list) =>
  list.filter(([old, neu]) => existsSync(join(dir, old)) || existsSync(join(dir, neu)));

describe("eski betik adları", () => {
  it("her eski ad yeni betiğe giden ince sarmalayıcıdır", () => {
    for (const [old, neu] of shipped([...PS, ...JS])) {
      expect(existsSync(join(dir, neu)), neu).toBe(true);
      const s = readFileSync(join(dir, old), "utf8");
      expect(s, old).toContain(neu.split("/").pop());
      expect(s.split("\n").length, old).toBeLessThan(10);
    }
  });

  it("sarmalayıcı argümanları aynen geçirir, çıkış kodunu korur", () => {
    for (const [old] of shipped(PS).filter(([o]) => o !== "web-derleme.ps1")) {
      const s = readFileSync(join(dir, old), "utf8");
      expect(s, old).toMatch(/@args/);
      expect(s, old).toMatch(/exit \$\(if \(\$LASTEXITCODE\)/);
    }
    // nokta-kaynaklı yardımcı: işlevler çağıranın kapsamına girer
    expect(readFileSync(join(dir, "web-derleme.ps1"), "utf8")).toMatch(
      /^\. \(Join-Path \$PSScriptRoot "web-build\.ps1"\)/m,
    );
  });

  it.skipIf(process.platform !== "win32")(
    "eski parametre adları yeni betikte [Alias] ile çözülür",
    () => {
      const cases = [
        [
          "live-update.ps1",
          {
            Onceki: "Previous",
            Hedef: "Target",
            Bagimlilik: "Dependencies",
            Ayrik: "Detached",
            Web: "Web",
          },
        ],
        ["start.ps1", { Sessiz: "Quiet", Derle: "Build", Gelistirme: "Dev" }],
        ["stop.ps1", { Yalniz: "Only", TerminallerKalsin: "KeepTerminals" }],
        ["update.ps1", { Onceki: "Previous", SaglikHatasiBenzet: "SimulateHealthError" }],
        ["autostart.ps1", { Kaldir: "Remove", Durum: "Status" }],
      ];
      for (const [script, map] of cases) {
        const names = Object.keys(map)
          .map((n) => `'${n}'`)
          .join(",");
        const cmd = `$c = Get-Command '${join(dir, script)}'; @(${names}) | ForEach-Object { $n = $_; @($c.Parameters.Values | Where-Object { $_.Name -eq $n -or $_.Aliases -contains $n })[0].Name }`;
        const r = spawnSync(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", cmd],
          { encoding: "utf8", windowsHide: true },
        );
        expect(r.status, `${script}: ${r.stderr}`).toBe(0);
        expect(r.stdout.trim().split(/\r?\n/), script).toEqual(Object.values(map));
      }
    },
    60_000,
  );
});
