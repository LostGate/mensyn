import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import {
  NOTIFICATION_CLSID,
  IDENTITY,
  watchStray,
  clearStrayShortcut,
  strayShortcuts,
  isOurShortcut,
  writeShortcutIdentity,
  shortcutPaths,
  renamePaths,
  isStartMenuPointer,
  migrateShortcutNames,
  SHORTCUT_DESCRIPTION,
} from "./shortcut.cjs";

type Info = { target: string; args: string; appUserModelId: string; toastActivatorClsid?: string };

const OURS: Info = {
  target: String.raw`C:\workspace\sistem\node_modules\electron\dist\electron.exe`,
  args: String.raw`"C:\Workspace\sistem\apps\desktop"`,
  appUserModelId: "",
};

/** Electron shell'inin readShortcutLink/writeShortcutLink davranışını taklit eder. */
function fakeShell(files: Record<string, Info>, { writeNotPersisted = false } = {}) {
  const written: string[] = [];
  return {
    written,
    readShortcutLink: (path: string) => {
      if (!files[path]) throw new Error("okunamadı");
      return { ...files[path] };
    },
    writeShortcutLink: (
      path: string,
      op: string,
      o: { appUserModelId: string; toastActivatorClsid?: string },
    ) => {
      expect(op).toBe("update");
      written.push(path);
      if (!writeNotPersisted) files[path] = { ...files[path], ...o };
      return true;
    },
  };
}

describe("kısayol uygulama kimliği (AUMID)", () => {
  const appData = String.raw`C:\Users\x\AppData\Roaming`;
  const [startMenu, taskbar, oldTaskbar] = shortcutPaths(appData);

  it("Başlat menüsü ve görev çubuğuna sabitli kısayolu (eski adlı sabitleme dahil) kapsar", () => {
    expect(startMenu).toBe(join(appData, "Microsoft/Windows/Start Menu/Programs/Mensyn.lnk"));
    expect(taskbar).toBe(
      join(appData, "Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar/Mensyn.lnk"),
    );
    expect(oldTaskbar).toBe(
      join(appData, "Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar/Workspace.lnk"),
    );
    expect(IDENTITY).toBe("Mensyn");
  });

  it("eski kimlikli (Workspace) kısayola yeni kimlik yazılır, CLSID aynı kalır", () => {
    const files = {
      [oldTaskbar]: {
        ...OURS,
        appUserModelId: "Workspace",
        toastActivatorClsid: NOTIFICATION_CLSID,
      },
    };
    const shell = fakeShell(files);
    const [r] = writeShortcutIdentity({ shell, existsSync: () => true, paths: [oldTaskbar] });
    expect(r.result).toBe("yazildi");
    expect(files[oldTaskbar]).toMatchObject({
      appUserModelId: "Mensyn",
      toastActivatorClsid: NOTIFICATION_CLSID,
    });
  });

  it("kimliği ya da bildirim CLSID'si eksik kısayola yazar, doğrular; tamamını yeniden yazmaz", () => {
    // Windows CLSID'yi küçük harfle de döndürebilir: aynı sayılır.
    const files = {
      [startMenu]: {
        ...OURS,
        appUserModelId: IDENTITY,
        toastActivatorClsid: NOTIFICATION_CLSID.toLowerCase(),
      },
      [taskbar]: { ...OURS },
    };
    const shell = fakeShell(files);
    const result = writeShortcutIdentity({
      shell,
      existsSync: (y: string) => y in files,
      paths: [startMenu, taskbar],
    });
    expect(result.map((r: { result: string }) => r.result)).toEqual(["zaten", "yazildi"]);
    expect(shell.written).toEqual([taskbar]);
    expect(files[taskbar].appUserModelId).toBe(IDENTITY);
    expect(files[taskbar].toastActivatorClsid).toBe(NOTIFICATION_CLSID);
  });

  it("AUMID'si olup CLSID'si olmayan eski kısayola CLSID eklenir (2026-12-03 Electron.lnk)", () => {
    const files = { [startMenu]: { ...OURS, appUserModelId: IDENTITY } };
    const shell = fakeShell(files);
    const [r] = writeShortcutIdentity({ shell, existsSync: () => true, paths: [startMenu] });
    expect(r.result).toBe("yazildi");
    expect(files[startMenu].toastActivatorClsid).toBe(NOTIFICATION_CLSID);
    expect(NOTIFICATION_CLSID).toMatch(/^\{[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}\}$/);
  });

  it("yazma tutmazsa ya da okuma patlarsa 'hata' döner, sessizce başarılı saymaz", () => {
    const files = { [startMenu]: { ...OURS } };
    const shell = fakeShell(files, { writeNotPersisted: true });
    const [r] = writeShortcutIdentity({ shell, existsSync: () => true, paths: [startMenu] });
    expect(r.result).toBe("hata");
    const [r2] = writeShortcutIdentity({ shell, existsSync: () => true, paths: [taskbar] });
    expect(r2).toMatchObject({ result: "hata", error: "okunamadı" });
  });

  it("olmayan ya da başka uygulamayı açan kısayola dokunmaz", () => {
    const other = {
      target: String.raw`C:\Program Files\Workspace\Workspace.exe`,
      args: "",
      appUserModelId: "",
    };
    const files = { [startMenu]: other };
    const shell = fakeShell(files);
    const result = writeShortcutIdentity({
      shell,
      existsSync: (y: string) => y in files,
      paths: [startMenu, taskbar],
    });
    expect(result.map((r: { result: string }) => r.result)).toEqual(["baska", "yok"]);
    expect(shell.written).toEqual([]);
  });

  it("bizim kısayolu hedef ve argümandan tanır", () => {
    expect(isOurShortcut(OURS)).toBe(true);
    expect(isOurShortcut({ ...OURS, args: String.raw`C:\Workspace\sistem\apps\desktop\ ` })).toBe(
      true,
    );
    expect(isOurShortcut({ ...OURS, args: String.raw`"C:\baska\uygulama"` })).toBe(false);
    expect(isOurShortcut({ ...OURS, target: String.raw`C:\x\code.exe` })).toBe(false);
    expect(isOurShortcut(undefined)).toBe(false);
  });

  it("main.cjs açılışta aynı kimliği kullanır; kurulum betiği kısayola AUMID yazar", () => {
    const main = readFileSync(join(__dirname, "main.cjs"), "utf8");
    expect(main).toContain("app.setAppUserModelId(IDENTITY)");
    // CLSID AUMID'den önce verilir (Electron kaydı AUMID ile birlikte yapar).
    expect(main.indexOf("app.setToastActivatorCLSID(NOTIFICATION_CLSID)")).toBeGreaterThan(0);
    expect(main.indexOf("app.setToastActivatorCLSID(NOTIFICATION_CLSID)")).toBeLessThan(
      main.indexOf("app.setAppUserModelId(IDENTITY)"),
    );
    expect(main).toContain('shortcutPaths(app.getPath("appData"))');
    const script = readFileSync(
      join(__dirname, "..", "..", "scripts", "desktop-shortcut.ps1"),
      "utf8",
    );
    expect(script).toContain("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); // PKEY_AppUserModel_ID
    expect(script).toContain('$identity = "Mensyn"');
    expect(script).toContain('Join-Path $programs "Mensyn.lnk"');
    expect(script).toContain('ExtendedProperty("System.AppUserModel.ID")');
  });
});

describe("başıboş Electron kısayolu (bildirim başlığı)", () => {
  const folder = String.raw`C:\Users\x\AppData\Roaming\Microsoft\Windows\Start Menu\Programs`;
  const path = (name: string) => join(folder, name);
  // Electron 44'ün yazdığı kısayol (2026-12-03, laptop ve PC'de aynı): çıplak exe, argüman yok.
  const ELECTRON: Info = {
    target: String.raw`C:\workspace\istemci\electron\electron.exe`,
    args: "",
    appUserModelId: "Workspace",
  };
  const files = (): Record<string, Info> => ({
    [path("Workspace.lnk")]: { ...OURS, appUserModelId: "Workspace" },
    [path("Electron.lnk")]: { ...ELECTRON },
    [path("Discord.lnk")]: {
      target: String.raw`C:\Users\x\AppData\Local\Discord\Update.exe`,
      args: "",
      appUserModelId: "com.squirrel.Discord.Discord",
    },
    // Başka kimlikli Electron kısayolu (başka bir Electron uygulaması) korunur.
    [path("Baska.lnk")]: { ...ELECTRON, appUserModelId: "com.baska.uygulama" },
    // Argümanlı kopya bir uygulamayı açar: korunur.
    [path("Workspace (2).lnk")]: { ...OURS, appUserModelId: "Workspace" },
    [path("Mensyn.lnk")]: { ...OURS, appUserModelId: "Mensyn" },
    // Ad değişiminden sonra Electron'un yeni kimlikle yazdığı kopya da başıboştur.
    [path("Electron (2).lnk")]: { ...ELECTRON, appUserModelId: "Mensyn" },
  });

  it("yalnız kimliğimizi (yeni ya da eski) taşıyan argümansız electron.exe kısayolunu bulur ve kaldırır", () => {
    const d = files();
    const shell = fakeShell(d);
    const readdirSync = () => [...Object.keys(d).map((k) => k.slice(folder.length + 1)), "x.url"];
    expect(strayShortcuts({ shell, readdirSync, folder })).toEqual([
      path("Electron.lnk"),
      path("Electron (2).lnk"),
    ]);
    const deleted: string[] = [];
    const result = clearStrayShortcut({
      shell,
      readdirSync,
      unlinkSync: (y: string) => deleted.push(y),
      folder,
    });
    expect(result).toEqual([path("Electron.lnk"), path("Electron (2).lnk")]);
    expect(deleted).toEqual([path("Electron.lnk"), path("Electron (2).lnk")]);
  });

  it("klasör okunamazsa ya da silinemezse sessizce geçer", () => {
    const shell = fakeShell(files());
    expect(
      strayShortcuts({
        shell,
        readdirSync: () => {
          throw new Error("yok");
        },
        folder,
      }),
    ).toEqual([]);
    expect(
      clearStrayShortcut({
        shell,
        readdirSync: () => ["Electron.lnk"],
        unlinkSync: () => {
          throw new Error("kilitli");
        },
        folder,
      }),
    ).toEqual([]);
  });

  it("main.cjs açılışta ve her bildirimde temizler", () => {
    const main = readFileSync(join(__dirname, "main.cjs"), "utf8");
    expect(main).toContain("clearShortcut: () => clearStray()");
    expect(main).toMatch(/shortcutIdentity\(\) \{[\s\S]*?clearStray\(\);\n\}/);
  });
});

describe("Başlat menüsü izleme (başıboş kısayol yazıldığı an)", () => {
  it(".lnk olayları birleştirilip beklemeden sonra bir kez temizlenir; diğer dosyalar yok sayılır", () => {
    let listener: (event: string, name: string | null) => void = () => {};
    let closed = false;
    const scheduled = new Map<number, () => void>();
    let no = 0;
    const cleanup: number[] = [];
    const release = watchStray({
      watch: (_k: string, f: typeof listener) => {
        listener = f;
        return { close: () => (closed = true), on: () => {} };
      },
      folder: "Programs",
      clear: () => cleanup.push(1),
      schedule: (f: () => void) => (scheduled.set(++no, f), no),
      cancel: (id: number) => scheduled.delete(id),
    });
    listener("rename", "Electron.lnk");
    listener("change", "Electron.lnk");
    listener("change", "desktop.ini");
    expect(scheduled.size).toBe(1);
    for (const f of scheduled.values()) f();
    expect(cleanup).toEqual([1]);
    release();
    expect(closed).toBe(true);
  });

  it("izleme kurulamazsa sessizce geçer", () => {
    const release = watchStray({
      watch: () => {
        throw new Error("yok");
      },
      folder: "Programs",
      clear: () => {},
    });
    expect(() => release()).not.toThrow();
  });

  it("main.cjs açılışta izlemeyi kurar", () => {
    const main = readFileSync(join(__dirname, "main.cjs"), "utf8");
    expect(main).toContain("watchStray({ watch, folder: startMenuFolder(), clear: clearStray })");
  });
});

describe("kısayol ad göçü (Workspace → Mensyn, 2026-12-06)", () => {
  const appData = String.raw`C:\Users\x\AppData\Roaming`;
  const desktop = String.raw`C:\Users\x\Desktop`;
  const programs = join(appData, "Microsoft/Windows/Start Menu/Programs");
  const fs = (files: Record<string, Info & { description?: string }>) => {
    const shell = {
      readShortcutLink: (p: string) => {
        if (!files[p]) throw new Error("okunamadı");
        return { ...files[p] };
      },
      writeShortcutLink: (p: string, op: string, o: { description?: string }) => {
        expect(op).toBe("update");
        files[p] = { ...files[p], ...o };
        return true;
      },
    };
    return {
      shell,
      existsSync: (p: string) => p in files,
      renameSync: (from: string, to: string) => {
        files[to] = files[from];
        delete files[from];
      },
      unlinkSync: (p: string) => {
        delete files[p];
      },
    };
  };

  it("Başlat menüsü ve masaüstündeki eski adı yeni ada taşır", () => {
    expect(renamePaths({ appData, desktop })).toEqual([
      { from: join(programs, "Workspace.lnk"), to: join(programs, "Mensyn.lnk") },
      {
        from: join(desktop, "Workspace.lnk"),
        to: join(desktop, "Mensyn.lnk"),
        pointerSource: join(programs, "Mensyn.lnk"),
      },
    ]);
  });

  it("masaüstündeki Başlat menüsü işaretçisini yeni Başlat menüsü kısayolunun kopyasıyla değiştirir", () => {
    const u = (t: string) => Buffer.from(t, "utf16le");
    const pointerBytes = Buffer.concat([u("Start Menu"), u("Programs"), u("Workspace.lnk")]);
    const oldStart = join(programs, "Workspace.lnk");
    const oldDesk = join(desktop, "Workspace.lnk");
    const files: Record<string, Info> = {
      [oldStart]: { ...OURS },
      [oldDesk]: { target: "", args: "", appUserModelId: "" },
    };
    const copied: string[][] = [];
    const io = fs(files);
    const result = migrateShortcutNames({
      ...io,
      readFileSync: (p: string) => (p === oldDesk ? pointerBytes : Buffer.from("")),
      copyFileSync: (a: string, b: string) => {
        copied.push([a, b]);
        files[b] = { ...files[a] };
      },
      pairs: renamePaths({ appData, desktop }),
    });
    expect(result.map((r: { result: string }) => r.result)).toEqual(["tasindi", "kopyalandi"]);
    expect(copied).toEqual([[join(programs, "Mensyn.lnk"), join(desktop, "Mensyn.lnk")]]);
    expect(Object.keys(files).sort()).toEqual(
      [join(desktop, "Mensyn.lnk"), join(programs, "Mensyn.lnk")].sort(),
    );
  });

  it("hedefi boş ama Başlat menüsünü göstermeyen kısayol işaretçi sayılmaz", () => {
    const u = (t: string) => Buffer.from(t, "utf16le");
    expect(
      isStartMenuPointer({ target: "" }, Buffer.concat([u("Start Menu"), u("Workspace.lnk")])),
    ).toBe(true);
    expect(isStartMenuPointer({ target: "" }, u("Desktop Workspace.lnk"))).toBe(false);
    expect(
      isStartMenuPointer(
        { target: "C:/x.exe" },
        Buffer.concat([u("Start Menu"), u("Workspace.lnk")]),
      ),
    ).toBe(false);
  });

  it("bizim kısayolu yeniden adlandırır, özelliklerini korur, açıklamayı günceller", () => {
    const old = join(programs, "Workspace.lnk");
    const files: Record<string, Info & { description?: string }> = {
      [old]: { ...OURS, appUserModelId: "Workspace", toastActivatorClsid: NOTIFICATION_CLSID },
    };
    const io = fs(files);
    const [r] = migrateShortcutNames({ ...io, pairs: renamePaths({ appData, desktop }) });
    expect(r.result).toBe("tasindi");
    expect(files[old]).toBeUndefined();
    expect(files[join(programs, "Mensyn.lnk")]).toMatchObject({
      target: OURS.target,
      args: OURS.args,
      toastActivatorClsid: NOTIFICATION_CLSID,
      description: SHORTCUT_DESCRIPTION,
    });
  });

  it("yeni adlı kısayol varsa eski kopyayı siler; başka uygulamanın kısayoluna ve olmayana dokunmaz", () => {
    const files: Record<string, Info> = {
      [join(programs, "Workspace.lnk")]: { ...OURS },
      [join(programs, "Mensyn.lnk")]: { ...OURS },
      [join(desktop, "Workspace.lnk")]: {
        target: String.raw`C:\x\Workspace.exe`,
        args: "",
        appUserModelId: "",
      },
    };
    const io = fs(files);
    const result = migrateShortcutNames({ ...io, pairs: renamePaths({ appData, desktop }) });
    expect(result.map((r: { result: string }) => r.result)).toEqual(["silindi", "baska"]);
    expect(Object.keys(files).sort()).toEqual(
      [join(programs, "Mensyn.lnk"), join(desktop, "Workspace.lnk")].sort(),
    );
    expect(
      migrateShortcutNames({ ...fs({}), pairs: renamePaths({ appData, desktop }) })[0].result,
    ).toBe("yok");
  });

  it("taşıma patlarsa 'hata' döner", () => {
    const old = join(programs, "Workspace.lnk");
    const io = fs({ [old]: { ...OURS } });
    const [r] = migrateShortcutNames({
      ...io,
      renameSync: () => {
        throw new Error("kilitli");
      },
      pairs: [{ from: old, to: join(programs, "Mensyn.lnk") }],
    });
    expect(r).toMatchObject({ result: "hata", error: "kilitli" });
  });

  it("main.cjs göçü kimlik yazımından önce, masaüstü yolunu da vererek çalıştırır", () => {
    const main = readFileSync(join(__dirname, "main.cjs"), "utf8");
    expect(main).toContain(
      'renamePaths({ appData: app.getPath("appData"), desktop: app.getPath("desktop") })',
    );
    expect(main.indexOf("migrateShortcutNames({")).toBeLessThan(
      main.indexOf("writeShortcutIdentity({"),
    );
  });
});
