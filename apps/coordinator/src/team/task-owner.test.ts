// Yazışma yönlendirmesi: koordinatör çalışana iş verince iş sahibi ve koordinatörün görülme zamanı
// kaydedilir; çalışan kancası koordinatöre giden mesajın adresini etikete ve açık ada göre düzeltir.
// Kanca betiği gerçek node süreciyle çalıştırılır (terminaldeki Claude Code'un çalıştırdığı gibi).
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { teamRoleList } from "@workspace/shared";
import { TaskChangeWatcher, type TaskChangeTeam } from "./task-change";
import {
  TASK_OWNER_HOOK,
  TASK_OWNER_HOOK_FILE,
  taskOwnerFile,
  saveTaskOwner,
  readTaskOwners,
  coordinatorProject,
  readCoordinators,
  redirectLog,
  readRedirects,
} from "./task-owner";
import { writeRoleFiles } from "./terminals";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "is-sahibi-"));
  writeFileSync(join(dir, TASK_OWNER_HOOK_FILE), TASK_OWNER_HOOK);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Çalışan kancasını çalıştırır; updatedInput varsa onu, yoksa null döner. */
function hook(
  role: string,
  tool_input: Record<string, unknown>,
  prefix?: string,
): Record<string, unknown> | null {
  const r = spawnSync(
    process.execPath,
    [
      join(dir, TASK_OWNER_HOOK_FILE),
      taskOwnerFile(dir),
      redirectLog(dir),
      role,
      ...(prefix ? [prefix] : []),
    ],
    {
      input: JSON.stringify({
        hook_event_name: "PreToolUse",
        tool_name: "SendMessage",
        tool_input,
      }),
      encoding: "utf8",
      windowsHide: true,
    },
  );
  expect(r.status).toBe(0);
  if (!r.stdout.trim()) return null;
  const j = JSON.parse(r.stdout) as {
    hookSpecificOutput: { permissionDecision: string; updatedInput: Record<string, unknown> };
  };
  expect(j.hookSpecificOutput.permissionDecision).toBe("allow");
  return j.hookSpecificOutput.updatedInput;
}

const owner = (coordinator: string, project: string | null = null, time = Date.now()) => ({
  coordinator: coordinator,
  project: project,
  topic: null,
  time: time,
});

describe("çalışan kancası: yanlış adresli mesaj işi veren koordinatöre", () => {
  it("genel koordinatöre giden cevap, işi veren proje koordinatörüne çevrilir; günlüğe yazılır", () => {
    saveTaskOwner(dir, "calisan4", owner("koordinator-video-projesi", "video-projesi"));
    const out = hook("calisan4", {
      to: "koordinator",
      message: "[video-projesi] Envanter bitti",
      summary: "bitti",
    });
    expect(out).toEqual({
      to: "koordinator-video-projesi",
      message: "[video-projesi] Envanter bitti",
      summary: "bitti",
    });
    expect(readRedirects(dir)).toMatchObject([
      {
        role: "calisan4",
        kind: "yonlendirildi",
        from: "koordinator",
        to: "koordinator-video-projesi",
      },
    ]);
  });

  it("başka proje koordinatörüne yanlış etiketle giden cevap da işi verene gider", () => {
    saveTaskOwner(dir, "calisan2", owner("koordinator-video-projesi", "video-projesi"));
    const out = hook("calisan2", { to: "koordinator-robot-projesi", message: "[video-projesi] bitti" });
    expect(out?.to).toBe("koordinator-video-projesi");
  });

  it("proje koordinatörüne etiketsiz mesaja adresin projesi eklenir; düz koordinator genelde kalır", () => {
    saveTaskOwner(dir, "calisan1", owner("koordinator-video-projesi", "video-projesi"));
    expect(hook("calisan1", { to: "koordinator-video-projesi", message: "Bitti" })).toEqual({
      to: "koordinator-video-projesi",
      message: "[video-projesi] Bitti",
    });
    expect(hook("calisan1", { to: "koordinator", message: "Bitti" })).toBeNull();
  });

  it("doğru adres + etiket ve kaydı olmayan çalışan: dokunulmaz (çalışana giden mesaj: aşağıda, engellenir)", () => {
    saveTaskOwner(dir, "calisan1", owner("koordinator-video-projesi", "video-projesi"));
    expect(
      hook("calisan1", { to: "koordinator-video-projesi", message: "[video-projesi] Bitti" }),
    ).toBeNull();
    expect(hook("calisan6", { to: "koordinator", message: "Bitti" })).toBeNull();
    expect(readRedirects(dir)).toEqual([]);
  });

  it("[ref] ekli ad eşleşir; uds adresi değişmez, günlüğe yazılır", () => {
    saveTaskOwner(dir, "calisan1", owner("koordinator-video-projesi", "video-projesi"));
    expect(
      hook("calisan1", { to: "koordinator-video-projesi [ab12cd]", message: "[video-projesi] Bitti" }),
    ).toBeNull();
    expect(hook("calisan1", { to: "uds:\\\\.\\pipe\\x", message: "Bitti" })).toBeNull();
    expect(readRedirects(dir)).toMatchObject([{ kind: "uds" }]);
  });

  it("adres ve etiket aynı başka projeyi açıkça gösteriyorsa bilerek yazılmıştır: dokunulmaz", () => {
    saveTaskOwner(dir, "calisan3", owner("koordinator-video-projesi", "video-projesi"));
    expect(
      hook("calisan3", { to: "koordinator-robot-projesi", message: "[robot-projesi] soru" }),
    ).toBeNull();
  });

  it("proje koordinatörü kendi adıyla hedeflenir: iş sahibi genel olsa da adres değişmez", () => {
    saveTaskOwner(dir, "calisan5", owner("koordinator"));
    expect(hook("calisan5", { to: "koordinator-robot-projesi", message: "Bitti" })).toEqual({
      to: "koordinator-robot-projesi",
      message: "[robot-projesi] Bitti",
    });
  });

  it("deneme öneki: önekli ad doğru sayılır, öneksiz yanlış ad önekli doğru ada çevrilir", () => {
    saveTaskOwner(dir, "calisan1", owner("deneme-koordinator-video-projesi", "video-projesi"));
    expect(
      hook(
        "calisan1",
        { to: "deneme-koordinator-video-projesi", message: "[video-projesi] x" },
        "deneme-",
      ),
    ).toBeNull();
    expect(hook("calisan1", { to: "koordinator", message: "[video-projesi] x" }, "deneme-")?.to).toBe(
      "deneme-koordinator-video-projesi",
    );
  });

  it("bozuk kayıt dosyası mesajı durdurmaz", () => {
    writeFileSync(taskOwnerFile(dir), "{bozuk");
    expect(hook("calisan1", { to: "koordinator", message: "Bitti" })).toBeNull();
  });
});

describe("çalışan kancası: genel koordinatöre katılan proje (Workspace)", () => {
  it("eski koordinator-workspace adresi, kayıt olmasa da genel koordinatöre gider; etiket korunur", () => {
    expect(hook("calisan2", { to: "koordinator-workspace", message: "[workspace] bitti" })).toEqual(
      {
        to: "koordinator",
        message: "[workspace] bitti",
      },
    );
    expect(readRedirects(dir)).toMatchObject([
      { role: "calisan2", kind: "yonlendirildi", from: "koordinator-workspace", to: "koordinator" },
    ]);
  });

  it("etiketsiz mesaja [workspace] eklenir; deneme önekinde önekli genel ada", () => {
    expect(hook("calisan2", { to: "koordinator-workspace [ab12cd]", message: "Bitti" })).toEqual({
      to: "koordinator",
      message: "[workspace] Bitti",
    });
    expect(
      hook("calisan2", { to: "deneme-koordinator-workspace", message: "x" }, "deneme-")?.to,
    ).toBe("deneme-koordinator");
  });

  it("eski iş sahibi kaydı koordinator-workspace ise cevap genel koordinatörde kalır", () => {
    saveTaskOwner(dir, "calisan4", owner("koordinator-workspace", "workspace"));
    expect(hook("calisan4", { to: "koordinator", message: "[workspace] Bitti" })).toBeNull();
    expect(
      hook("calisan4", { to: "koordinator-robot-projesi", message: "[workspace] Bitti" }),
    ).toEqual({ to: "koordinator", message: "[workspace] Bitti" });
  });
});

describe("çalışan kancası: etiket hedefi belirler, iş sahibi değil (2026-11-16)", () => {
  it("son işi robot-projesi veren çalışanın [workspace] mesajı genel koordinatörde kalır", () => {
    saveTaskOwner(dir, "calisan4", owner("koordinator-robot-projesi", "robot-projesi"));
    expect(hook("calisan4", { to: "koordinator", message: "[workspace] bitti" })).toBeNull();
    expect(
      hook("calisan4", { to: "koordinator [97f16f]", message: "[workspace] bitti" }),
    ).toBeNull();
    expect(hook("calisan4", { to: "koordinator", message: "bitti" })).toBeNull();
    expect(readRedirects(dir)).toEqual([]);
  });

  it("ters yön: son işi genel veren çalışanın koordinator-robot-projesi mesajı robot-projesi'da kalır", () => {
    // calisan5, 2026-11-16: açık adres + etiket genel koordinatöre çevrilmişti
    saveTaskOwner(dir, "calisan5", owner("koordinator", "workspace"));
    expect(
      hook("calisan5", { to: "koordinator-robot-projesi", message: "[robot-projesi] J2 bitti" }),
    ).toBeNull();
    expect(hook("calisan5", { to: "koordinator-robot-projesi", message: "J2 bitti" })).toEqual({
      to: "koordinator-robot-projesi",
      message: "[robot-projesi] J2 bitti",
    });
    expect(readRedirects(dir).filter((k) => k.kind === "yonlendirildi")).toEqual([]);
  });

  it("[robot-projesi] etiketli mesaj, oturumu görülen robot-projesi koordinatörüne gider", () => {
    // işi genel verdi, ama robot-projesi koordinatörü başka bir çalışana yakın zamanda iş verdi
    saveTaskOwner(dir, "calisan2", owner("koordinator-robot-projesi", "robot-projesi"));
    saveTaskOwner(dir, "calisan4", owner("koordinator", "workspace"));
    expect(hook("calisan4", { to: "koordinator", message: "[robot-projesi] J1 bitti" })).toEqual({
      to: "koordinator-robot-projesi",
      message: "[robot-projesi] J1 bitti",
    });
    expect(readRedirects(dir)).toMatchObject([
      { role: "calisan4", kind: "yonlendirildi", to: "koordinator-robot-projesi", reason: "etiket" },
    ]);
  });

  it("proje koordinatörü görülmediyse ya da kaydı eskiyse etiketli mesaj genelde kalır", () => {
    expect(hook("calisan4", { to: "koordinator", message: "[robot-projesi] x" })).toBeNull();
    saveTaskOwner(dir, "calisan2", owner("koordinator-robot-projesi", "robot-projesi", 1));
    expect(hook("calisan4", { to: "koordinator", message: "[robot-projesi] x" })).toBeNull();
    // yanlış proje adresi + görülmeyen etiket projesi: genele
    expect(hook("calisan4", { to: "koordinator-cad-projesi", message: "[robot-projesi] x" })).toEqual({
      to: "koordinator",
      message: "[robot-projesi] x",
    });
  });

  it("çevrilen mesaj ulaşmayıp yeniden gönderilirse genele bırakılır (döngü yok)", () => {
    saveTaskOwner(dir, "calisan2", owner("koordinator-robot-projesi", "robot-projesi"));
    const m = { to: "koordinator", message: "[robot-projesi] J1 bitti" };
    expect(hook("calisan4", m)?.to).toBe("koordinator-robot-projesi");
    expect(hook("calisan4", m)).toBeNull();
    expect(readRedirects(dir).at(-1)).toMatchObject({
      kind: "genelde-kaldi",
      reason: "oturum-dustu",
    });
    // farklı mesaj yine projeye gider
    expect(hook("calisan4", { ...m, message: "[robot-projesi] başka" })?.to).toBe(
      "koordinator-robot-projesi",
    );
  });

  it("etiket gibi görünen ara başlık ([devam]) proje sayılmaz", () => {
    expect(hook("calisan4", { to: "koordinator", message: "[devam] sürüyor" })).toBeNull();
  });

  it("iş sahibi kaydı koordinatörün görülme zamanını da yazar", () => {
    saveTaskOwner(dir, "calisan2", owner("koordinator-robot-projesi", "robot-projesi", 42));
    expect(readCoordinators(dir)).toEqual({ "koordinator-robot-projesi": 42 });
  });
});

describe("iş sahibi kaydı", () => {
  const team: TaskChangeTeam = {
    snapshot: () =>
      ["calisan1", "calisan2"].map((id) => ({
        id,
        open: true,
        lastOutputAt: 0,
        busy: true, // meşgul: sıfırlama yok, yalnız kayıt
        baglam: 50_000,
      })),
    submit: () => true,
    newSession: () => true,
  };

  it("koordinatör çalışana yazınca işi veren oturum ve proje kaydedilir; en yeni iş kazanır", async () => {
    let t = 10;
    const b = new TaskChangeWatcher(team, {
      now: () => t,
      saveOwner: (role, s) => saveTaskOwner(dir, role, s),
    });
    await b.before("calisan1", "[workspace] calisma ac sistem ofis — ofis sayfası", "koordinator");
    expect(readTaskOwners(dir).calisan1).toEqual({
      coordinator: "koordinator",
      project: "workspace",
      topic: "ofis",
      time: 10,
    });
    t = 20;
    await b.before("calisan1", "Şu videoyu kes", "koordinator-video-projesi");
    expect(readTaskOwners(dir).calisan1).toMatchObject({
      coordinator: "koordinator-video-projesi",
      project: "video-projesi",
      topic: null,
    });
    t = 30;
    await b.before("calisan1", "[devam] bir de altyazı", "koordinator-video-projesi");
    expect(readTaskOwners(dir).calisan1).toMatchObject({ project: "video-projesi", time: 30 });
    // koordinatöre giden (çalışan olmayan) adres kayıt üretmez
    await b.before("koordinator-workspace", "x", "koordinator");
    expect(Object.keys(readTaskOwners(dir))).toEqual(["calisan1"]);
  });

  it("kimden verilmezse (eski çağrı) kayıt yazılmaz", async () => {
    const b = new TaskChangeWatcher(team, { saveOwner: (role, s) => saveTaskOwner(dir, role, s) });
    await b.before("calisan2", "[workspace] iş");
    expect(readTaskOwners(dir)).toEqual({});
  });

  it("koordinatör adından proje", () => {
    expect(coordinatorProject("koordinator")).toBeNull();
    expect(coordinatorProject("koordinator-oyun-projesi")).toBe("oyun-projesi");
    expect(coordinatorProject("deneme-koordinator-workspace")).toBe("workspace");
  });
});

describe("çalışan terminal ayarı", () => {
  it("SendMessage kancası ayara ve betik klasöre yazılır", () => {
    const role = teamRoleList().find((r) => r.id === "calisan1")!;
    const { settings } = writeRoleFiles(dir, role, { sessionHook: true });
    const setting = JSON.parse(readFileSync(settings, "utf8")) as {
      hooks: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] };
    };
    const m = setting.hooks.PreToolUse.find((h) => h.matcher === "SendMessage");
    expect(m?.hooks[0]?.command).toContain(TASK_OWNER_HOOK_FILE);
    expect(m?.hooks[0]?.command).toContain("calisan1");
    expect(readFileSync(join(dir, TASK_OWNER_HOOK_FILE), "utf8")).toBe(TASK_OWNER_HOOK);
  });
});

describe("çalışandan çalışana mesaj (kodla engel)", () => {
  function rawHook(role: string, tool_input: Record<string, unknown>, prefix?: string) {
    const r = spawnSync(
      process.execPath,
      [
        join(dir, TASK_OWNER_HOOK_FILE),
        taskOwnerFile(dir),
        redirectLog(dir),
        role,
        ...(prefix ? [prefix] : []),
      ],
      {
        input: JSON.stringify({
          hook_event_name: "PreToolUse",
          tool_name: "SendMessage",
          tool_input,
        }),
        encoding: "utf8",
        windowsHide: true,
      },
    );
    expect(r.status).toBe(0);
    return r.stdout.trim()
      ? (JSON.parse(r.stdout) as {
          hookSpecificOutput: { permissionDecision: string; permissionDecisionReason?: string };
        })
      : null;
  }

  it("başka çalışana (yeni ya da eski uzman adıyla, önekli) giden mesajı durdurur", () => {
    for (const [to, prefix] of [
      ["calisan2", undefined],
      ["Calisan3 [ab12cd]", undefined],
      ["mekanik", undefined],
      ["dnm-calisan4", "dnm-"],
    ] as const) {
      const r = rawHook("calisan1", { to, message: "[robot-projesi] şuna bakar mısın" }, prefix);
      expect(r?.hookSpecificOutput.permissionDecision, to).toBe("deny");
      expect(r?.hookSpecificOutput.permissionDecisionReason).toContain(
        "your only counterpart is the coordinator",
      );
    }
    expect(readRedirects(dir).some((k) => k.kind === "calisana-engellendi")).toBe(true);
  });

  it("koordinatöre giden mesaj engellenmez", () => {
    const r = rawHook("calisan1", { to: "koordinator", message: "[workspace] bitti" });
    expect(r?.hookSpecificOutput.permissionDecision).not.toBe("deny");
  });

  it("ara sonuç mesajı (etiketli, uds: dahil) durdurulur; soru ve teslim geçer", () => {
    for (const [to, message] of [
      ["koordinator", "[workspace] [#7] Ara sonuç: taslak bitti"],
      ["koordinator-robot-projesi", "Ara sonuç: ilk render hazır"],
      ["uds:\\\\.\\pipe\\x", "[cad-projesi] ara sonuç : yarısı bitti"],
      ["koordinator", "[workspace] [#7] Progress: draft done"],
    ] as const) {
      const r = rawHook("calisan1", { to, message });
      expect(r?.hookSpecificOutput.permissionDecision, message).toBe("deny");
      expect(r?.hookSpecificOutput.permissionDecisionReason).toContain("task progress");
    }
    expect(readRedirects(dir).filter((k) => k.kind === "ara-engellendi")).toHaveLength(4);
    for (const message of [
      "[workspace] [#7] Soru: Renk hangisi?",
      "[workspace] [#7] Bitti: x · Dosyalar: y\nKanıt: test → 3/3\nÖz puan: 4/5",
      "[workspace] Ara sonuçta şunu gördüm, hata var",
    ]) {
      const r = rawHook("calisan1", { to: "koordinator", message });
      expect(r?.hookSpecificOutput.permissionDecision, message).not.toBe("deny");
    }
  });
});
