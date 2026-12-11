import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  CONTINUE_IDLE_MS,
  CONTINUE_FILE,
  CONTINUE_LIFETIME_MS,
  UpdateContinue,
  continueMembers,
} from "./update-resume";
import type { Logger } from "./logger";

const log = { info() {}, warn() {}, error() {} } as unknown as Logger;
const root = mkdtempSync(join(tmpdir(), "ws-devam-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

interface Member {
  id: string;
  busy: boolean;
  open: boolean;
  lastOutputAt: number;
}

describe("devamUyeleri", () => {
  it("yalnız meşgul ya da açık işi olan çalışanlar; koordinatör hariç", () => {
    const u = (id: string, busy: boolean): Member => ({ id, busy, open: true, lastOutputAt: 0 });
    const tasks = (id: string) => (id === "calisan3" ? [{ project: "roblox" }] : []);
    expect(
      continueMembers(
        [u("koordinator", true), u("calisan1", true), u("calisan2", false), u("calisan3", false)],
        tasks,
      ),
    ).toEqual([
      { id: "calisan1", proje: null, isli: false },
      { id: "calisan3", proje: "roblox", isli: true },
    ]);
  });
});

describe("güncelleme simülasyonu (uçtan uca)", () => {
  it("işi süren çalışana devam mesajı gider, boştakine gitmez", () => {
    const file = join(root, CONTINUE_FILE);
    let now = 1_000_000_000_000;
    const members: Member[] = [
      { id: "calisan1", busy: true, open: true, lastOutputAt: now }, // güncellemede çalışıyor
      { id: "calisan2", busy: false, open: true, lastOutputAt: now - 3_600_000 }, // boşta, işi yok
      { id: "calisan3", busy: false, open: true, lastOutputAt: now - 60_000 }, // açık işi var
      { id: "calisan4", busy: false, open: true, lastOutputAt: now - 60_000 }, // açık iş, sonra döner
    ];
    let tasks: Record<string, { project: string }[]> = {
      calisan3: [{ project: "oyun-projesi" }],
      calisan4: [{ project: "workspace" }],
    };
    const incoming: { id: string; text: string }[] = [];
    const teamLike = {
      snapshot: () => members.map((u) => ({ ...u })),
      submit: (id: string, text: string) => {
        incoming.push({ id, text: text });
        return true;
      },
    };
    const sur = (pid: number) =>
      new UpdateContinue({
        dosya: file,
        ekip: teamLike,
        tasks: (id) => tasks[id] ?? [],
        log,
        now: () => now,
        pid,
      });

    // Eski koordinatör güncellemeyi uygulamadan önce kaydeder; kapanmadan önceki tik mesaj göndermez.
    const old = sur(100);
    expect(old.kaydet("3fcf372").map((u) => u.id)).toEqual(["calisan1", "calisan3", "calisan4"]);
    expect(old.tick()).toEqual([]);
    expect(existsSync(file)).toBe(true);

    // Yeni koordinatör açıldı. calisan4 o arada sonucu döndü (iş kapandı).
    tasks = { calisan3: [{ project: "oyun-projesi" }] };
    const fresh = sur(200);
    now += 5_000;
    expect(fresh.tick()).toEqual(["calisan3"]); // calisan1 hâlâ çalışıyor: beklenir
    expect(incoming[0]!.text).toMatch(/^\[oyun-projesi\] \[devam\] The update is finished/);

    // calisan1 boşa düştü ama az önce çıktı verdi: biraz beklenir, sonra mesaj gider.
    members[0]!.busy = false;
    members[0]!.lastOutputAt = now;
    expect(fresh.tick()).toEqual([]);
    now += CONTINUE_IDLE_MS;
    expect(fresh.tick()).toEqual(["calisan1"]);
    expect(incoming.map((g) => g.id)).toEqual(["calisan3", "calisan1"]); // calisan2 ve calisan4 yok
    expect(existsSync(file)).toBe(false);

    // Sonraki tikler bir şey göndermez.
    now += 60_000;
    expect(fresh.tick()).toEqual([]);
  });

  it("terminal kapalıyken bekler, eski kayıt zaman aşımında düşer", () => {
    const file = join(root, "zaman-asimi.json");
    let now = 2_000_000_000_000;
    const member: Member = { id: "calisan5", busy: true, open: true, lastOutputAt: now };
    const incoming: string[] = [];
    const teamLike = {
      snapshot: () => [{ ...member }],
      submit: (id: string) => (incoming.push(id), true),
    };
    const opts = { dosya: file, ekip: teamLike, tasks: () => [], log, now: () => now };
    new UpdateContinue({ ...opts, pid: 1 }).kaydet("abc");
    const fresh = new UpdateContinue({ ...opts, pid: 2 });
    member.busy = false;
    member.open = false; // terminal yenileniyor
    now += 60_000;
    expect(fresh.tick()).toEqual([]);
    now += CONTINUE_LIFETIME_MS;
    expect(fresh.tick()).toEqual([]);
    expect(existsSync(file)).toBe(false);
    expect(incoming).toEqual([]);
  });

  it("kimse çalışmıyorsa kayıt yazılmaz", () => {
    const file = join(root, "bos.json");
    const teamLike = {
      snapshot: () => [{ id: "calisan1", busy: false, open: true, lastOutputAt: 0 }],
      submit: () => true,
    };
    expect(
      new UpdateContinue({ dosya: file, ekip: teamLike, tasks: () => [], log }).kaydet("x"),
    ).toEqual([]);
    expect(existsSync(file)).toBe(false);
  });
});
