import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TeamAction, TeamMessage } from "@workspace/db";
import { teamRoleList } from "@workspace/shared";
import { repoRoot } from "../env";
import {
  IDLE_DELAY_MS,
  NOT_FROZEN_MS,
  Awareness,
  APPROVAL_STALL_MS,
  STUCK_MS,
  coordinatorSession,
  EMPTY_STATUS,
  type LedgerEntry,
  type Event,
  type MemberInput,
  warningGroup,
} from "./awareness";
import { MERGING_MS, AwarenessSubmit } from "./awareness-submit";
import {
  AwarenessLoop,
  WARNING_DELAY_MS,
  readStatus,
  awarenessPath,
  type SessionLike,
  type MemberInstant,
} from "./awareness-run";
import { statusText } from "../cli/team";

const T0 = Date.parse("2026-10-17T10:00:00Z");
const min = 60_000;
const member = (id: string, o: Partial<MemberInput> = {}): MemberInput => ({
  id,
  label: id === "calisan1" ? "Çalışan 1" : id,
  open: true,
  busy: false,
  onay: false,
  lastOutputAt: T0,
  ...o,
});
const message = (sender: string, recipient: string, time: number, summary = "iş"): TeamMessage => ({
  id: `${sender}-${recipient}-${time}`,
  sender: sender,
  recipient: recipient,
  time: new Date(time).toISOString(),
  summary: summary,
});
const empty = { assignments: [], memberMessages: [], guncelleme: null, uyarilar: [] };

describe("farkındalık çekirdeği", () => {
  it("koordinatör oturum adı → proje", () => {
    expect(coordinatorSession("koordinator")).toBeNull();
    expect(coordinatorSession("koordinator-workspace")).toBe("workspace");
    expect(coordinatorSession("calisan1")).toBeUndefined();
  });

  it("başladı ve (kısa duraklamada değil) boşa düştü bilgi olarak; onayda takılma acil", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [member("calisan1")] });
    // boşta görülen üye çalışmaya başladı
    const first = f.tick({
      ...empty,
      now: T0 + 1000,
      uyeler: [member("calisan1", { busy: true })],
    });
    expect(first.map((o) => [o.tur, o.acil])).toEqual([["basladi", false]]);
    expect(f.tick({ ...empty, now: T0 + 2000, uyeler: [member("calisan1")] })).toEqual([]);
    // kısa duraklama: geri çalışınca "başladı" çıkmaz
    expect(
      f.tick({ ...empty, now: T0 + 3000, uyeler: [member("calisan1", { busy: true })] }),
    ).toEqual([]);
    f.tick({ ...empty, now: T0 + 4000, uyeler: [member("calisan1")] });
    const idle = f.tick({ ...empty, now: T0 + 4000 + IDLE_DELAY_MS, uyeler: [member("calisan1")] });
    expect(idle.map((o) => [o.tur, o.acil])).toEqual([["bosta", false]]);
    const begin = f.tick({
      ...empty,
      now: T0 + 10 * min,
      uyeler: [member("calisan1", { busy: true })],
    });
    expect(begin.map((o) => o.tur)).toEqual(["basladi"]);
    // onay: 3 dk dolunca bir kez
    const t = T0 + 11 * min;
    expect(
      f.tick({ ...empty, now: t, uyeler: [member("calisan1", { busy: true, onay: true })] }),
    ).toEqual([]);
    const approval = f.tick({
      ...empty,
      now: t + APPROVAL_STALL_MS,
      uyeler: [member("calisan1", { busy: true, onay: true })],
    });
    expect(approval).toHaveLength(1);
    expect(approval[0]).toMatchObject({ tur: "onay_takildi", acil: true });
    expect(approval[0]!.metin).toContain(
      "Çalışan 1 has been waiting on a permission prompt for 3 min",
    );
    expect(
      f.tick({
        ...empty,
        now: t + APPROVAL_STALL_MS + min,
        uyeler: [member("calisan1", { busy: true, onay: true })],
      }),
    ).toEqual([]);
  });

  it("düz metinle soru: 3 dk cevap bekleyen üye işi veren oturuma bir kez acil; boşta/dönmedi yok", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [member("calisan1")] });
    const assignment = {
      proje: "robot-projesi",
      mesaj: message("koordinator", "calisan1", T0, "Site"),
    };
    f.tick({
      ...empty,
      now: T0 + 1000,
      uyeler: [member("calisan1", { busy: true })],
      assignments: [assignment],
    });
    // Tur soruyla bitti: çalışmıyor ama cevap bekliyor.
    const t = T0 + 5 * min;
    const answer = member("calisan1", { cevap: true });
    expect(f.tick({ ...empty, now: t, uyeler: [answer] })).toEqual([]);
    expect(f.tick({ ...empty, now: t + NOT_FROZEN_MS, uyeler: [answer] })).toEqual([]);
    const o = f.tick({ ...empty, now: t + APPROVAL_STALL_MS, uyeler: [answer] });
    expect(o.map((x) => [x.tur, x.acil, x.target])).toEqual([
      ["cevap_bekliyor", true, ["robot-projesi"]],
    ]);
    expect(o[0]!.metin).toContain("Çalışan 1 has been waiting for Ali's answer for 3 min");
    expect(f.tick({ ...empty, now: t + 10 * min, uyeler: [answer] })).toEqual([]);
    // Ali cevap verdi, üye çalışmaya döndü: yeni soru yeniden bildirilir.
    f.tick({ ...empty, now: t + 11 * min, uyeler: [member("calisan1", { busy: true })] });
    f.tick({ ...empty, now: t + 12 * min, uyeler: [answer] });
    const second = f.tick({ ...empty, now: t + 12 * min + APPROVAL_STALL_MS, uyeler: [answer] });
    expect(second.map((x) => x.tur)).toEqual(["cevap_bekliyor"]);
  });

  it("çift bildirim (2026-10-30): üyeye başka oturumdan yeni iş gelince bildirimler yalnız işi son veren oturuma", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [member("calisan6")] });
    // Önce Workspace oturumu, sonra Genel aynı üyeye iş verdi (Workspace'in işine dönüş gelmedi).
    f.tick({
      ...empty,
      now: T0 + 1000,
      uyeler: [member("calisan6", { busy: true })],
      assignments: [
        { proje: "workspace", mesaj: message("koordinator-workspace", "calisan6", T0, "eski") },
        { proje: null, mesaj: message("koordinator", "calisan6", T0 + 500, "cift-bildirim") },
      ],
    });
    const answer = member("calisan6", { cevap: true });
    const t = T0 + 5 * min;
    f.tick({ ...empty, now: t, uyeler: [answer] });
    const o = f.tick({ ...empty, now: t + APPROVAL_STALL_MS, uyeler: [answer] });
    expect(o.map((x) => [x.tur, x.target])).toEqual([["cevap_bekliyor", [null]]]);
    // Takıldı bildirimi de yalnız Genel'e (Workspace'in eski işi açık kalmadı).
    f.tick({
      ...empty,
      now: t + 6 * min,
      uyeler: [member("calisan6", { busy: true, lastOutputAt: t })],
    });
    const stuck = f.tick({
      ...empty,
      now: t + STUCK_MS + 7 * min,
      uyeler: [member("calisan6", { busy: true, lastOutputAt: t })],
    });
    expect(stuck.filter((x) => x.tur === "takili").map((x) => x.target)).toEqual([[null]]);
  });

  it("iş takibi: çalışıp boşa düşen ve dönmeyen üye bir kez bildirilir, işi veren oturuma", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [member("calisan1")] });
    const assignment = {
      proje: "workspace",
      mesaj: message("koordinator", "calisan1", T0, "Mobil düzelt"),
    };
    f.tick({
      ...empty,
      now: T0 + 1000,
      uyeler: [member("calisan1", { busy: true })],
      assignments: [assignment],
    });
    expect(f.durum().isler).toMatchObject([
      { uye: "calisan1", proje: "workspace", ozet: "Mobil düzelt" },
    ]);
    f.tick({
      ...empty,
      now: T0 + 5 * min,
      uyeler: [member("calisan1")],
      assignments: [assignment],
    });
    const o = f.tick({ ...empty, now: T0 + 5 * min + NOT_FROZEN_MS, uyeler: [member("calisan1")] });
    const notFrozen = o.find((x) => x.tur === "donmedi");
    expect(notFrozen).toMatchObject({ acil: true, target: ["workspace"] });
    expect(notFrozen!.metin).toContain("has not reported back");
    expect(
      f
        .tick({ ...empty, now: T0 + 30 * min, uyeler: [member("calisan1")] })
        .some((x) => x.tur === "donmedi"),
    ).toBe(false);
  });

  it("iş defteri: işten sonra teslim ya da soru kaydı varsa 'dönmedi' tahmini yapılmaz", () => {
    const run = (status: string | null, updated: number) => {
      const f = new Awareness();
      f.tick({ ...empty, now: T0, uyeler: [member("calisan1")] });
      const assignment = {
        proje: "workspace",
        mesaj: message("koordinator", "calisan1", T0, "İş"),
      };
      f.tick({
        ...empty,
        now: T0 + 1000,
        uyeler: [member("calisan1", { busy: true })],
        assignments: [assignment],
      });
      f.tick({
        ...empty,
        now: T0 + 5 * min,
        uyeler: [member("calisan1")],
        assignments: [assignment],
      });
      const ledger = status ? [{ role: "calisan1", status, updatedAt: updated }] : [];
      return f
        .tick({
          ...empty,
          now: T0 + 5 * min + NOT_FROZEN_MS,
          uyeler: [member("calisan1")],
          ledger: ledger,
        })
        .some((x) => x.tur === "donmedi");
    };
    expect(run("teslim", T0 + 4 * min)).toBe(false);
    expect(run("bekliyor", T0 + 4 * min)).toBe(false);
    // işten önceki teslim, başka durum ya da kayıt yok: eski davranış
    expect(run("teslim", T0 - 1)).toBe(true);
    expect(run("calisiyor", T0 + 4 * min)).toBe(true);
    expect(run(null, 0)).toBe(true);
  });

  it("dönüş beklemeyen eski iş: üye boşta ve defterde açık iş yoksa kapanır; defterde açık iş varsa kalır", () => {
    // 2026-12-06 Onyx: onaylı #193'e bilgi mesajı ([devam]) → defter kapalı kaldı, dönüş gelmedi;
    // farkındalık işi 24 saat açık kalıp çıkan üyenin kapanışını ve `team reset`i engelledi.
    const given = T0 - 13 * 60 * min;
    const start = {
      ...EMPTY_STATUS,
      isler: [
        {
          uye: "calisan10",
          proje: null,
          verildi: given,
          ozet: "bilgi",
          calisti: true,
          bildirildi: [],
        },
      ],
    };
    const run = (
      ledger: LedgerEntry[] | undefined,
      o: { calisti?: boolean; uye?: Partial<MemberInput> } = {},
    ) => {
      const f = new Awareness({
        ...start,
        isler: [{ ...start.isler[0]!, calisti: o.calisti ?? true }],
      });
      const uyeler = [member("calisan10", o.uye)];
      f.tick({ ...empty, now: T0, uyeler, ...(ledger ? { ledger } : {}) });
      f.tick({ ...empty, now: T0 + 5000, uyeler, ...(ledger ? { ledger } : {}) });
      return f.durum().isler.length;
    };
    const closed = {
      role: "calisan10",
      status: "onay",
      updatedAt: given + 25,
      followUpAt: given + 25,
    };
    expect(run([closed])).toBe(0);
    expect(
      run([closed, { role: "calisan10", status: "calisiyor", updatedAt: given + 60_000 }]),
    ).toBe(1);
    // koruma: defter okunamadı / bu işi görmedi, üye hiç çalışmadı ya da hâlâ meşgul → kalır
    expect(run(undefined)).toBe(1);
    expect(run([])).toBe(1);
    expect(run([{ ...closed, updatedAt: given - 1 }])).toBe(1);
    expect(run([closed], { calisti: false })).toBe(1);
    expect(run([closed], { uye: { busy: true } })).toBe(1);
    expect(run([closed], { uye: { waiting: "heavy" } })).toBe(1);
    expect(run([closed], { uye: { cevap: true } })).toBe(1);
  });

  it("dönüş beklemeyen iş: üye çalışıp boşa düşünce (boşta süresi dolunca) kapanır", () => {
    const f = new Awareness();
    const ledger = [{ role: "calisan1", status: "onay", updatedAt: T0 + 10 }];
    f.tick({ ...empty, now: T0, uyeler: [member("calisan1")] });
    const assignment = { proje: null, mesaj: message("koordinator", "calisan1", T0, "Bilgi") };
    f.tick({
      ...empty,
      now: T0 + 1000,
      uyeler: [member("calisan1", { busy: true })],
      assignments: [assignment],
      ledger,
    });
    f.tick({ ...empty, now: T0 + 2 * min, uyeler: [member("calisan1")], ledger });
    expect(f.durum().isler).toHaveLength(1);
    f.tick({ ...empty, now: T0 + 2 * min + IDLE_DELAY_MS, uyeler: [member("calisan1")], ledger });
    expect(f.durum().isler).toHaveLength(0);
  });

  it("elle yenileme: işi veren proje oturumuna ve her zaman genel koordinatöre; sistemin yenilemesi yalnız işi verene", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [member("calisan1")] });
    const assignment = {
      proje: "oyun-projesi",
      mesaj: message("koordinator", "calisan1", T0),
    };
    f.tick({ ...empty, now: T0 + 1000, uyeler: [member("calisan1")], assignments: [assignment] });
    const manual = f.tick({
      ...empty,
      now: T0 + 2000,
      uyeler: [member("calisan1", { yenileme: { time: T0 + 1500, kaynak: "kullanici" } })],
    });
    expect(manual).toMatchObject([
      {
        tur: "yenilendi",
        acil: true,
        hemen: true,
        target: [null, "oyun-projesi"],
        metin: "Çalışan 1 terminal was refreshed (Ali).",
      },
    ]);
    const system = f.tick({
      ...empty,
      now: T0 + 3000,
      uyeler: [member("calisan1", { yenileme: { time: T0 + 2500, kaynak: "sifirlama" } })],
    });
    expect(system).toMatchObject([
      { tur: "yenilendi", acil: false, target: ["oyun-projesi"] },
    ]);
  });

  it("açık görevliyken sıfırlanan terminal Genel koordinatöre hemen bildirilir (2026-12-11 Luna/Bolt)", () => {
    const open: LedgerEntry = {
      role: "calisan4",
      status: "calisiyor",
      no: 227,
      project: "workspace",
      title: "Günlük test zaman aşımı",
      givenAt: T0 - 60 * min,
      updatedAt: T0 - 30 * min,
    };
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [member("calisan4")], ledger: [open] });
    // Açılışta oturum sürdürülemedi, yeni oturum açıldı: açık iş var → acil, genel oturuma, hemen.
    const reset = f.tick({
      ...empty,
      now: T0 + 2000,
      uyeler: [member("calisan4", { yenileme: { time: T0 + 1500, kaynak: "acilis" } })],
      ledger: [open],
    });
    expect(reset).toMatchObject([{ tur: "yenilendi", acil: true, hemen: true, target: [null] }]);
    expect(reset[0]!.metin).toContain("open task (#227 [workspace] Günlük test zaman aşımı)");
    expect(reset[0]!.metin).toContain("could not be resumed");
    // Açık iş yokken (teslim edilmiş) sistem yenilemesi yalnız bilgi.
    const delivered = { ...open, status: "teslim" };
    const info = f.tick({
      ...empty,
      now: T0 + 4000,
      uyeler: [member("calisan4", { yenileme: { time: T0 + 3500, kaynak: "acilis" } })],
      ledger: [delivered],
    });
    expect(info.filter((e) => e.tur === "yenilendi")).toMatchObject([
      { tur: "yenilendi", acil: false },
    ]);
    // İş değişimi sıfırlaması bildirilmez: o an açık iş yalnız yeni verilen iştir.
    const fresh = { ...open, no: 228, givenAt: T0 + 5000, updatedAt: T0 + 5000 };
    const change = f.tick({
      ...empty,
      now: T0 + 7000,
      uyeler: [member("calisan4", { yenileme: { time: T0 + 6000, kaynak: "is_degisimi" } })],
      ledger: [fresh],
    });
    expect(change.filter((e) => e.tur === "yenilendi")).toMatchObject([
      { tur: "yenilendi", acil: false },
    ]);
  });

  it("koordinatör kapalıyken açık görevli terminal sıfırlandıysa ilk tikte yine bildirilir; eskiyse bildirilmez", () => {
    const open: LedgerEntry = {
      role: "calisan5",
      status: "verildi",
      no: 243,
      givenAt: T0 - 60 * min,
      updatedAt: T0 - 60 * min,
    };
    const recent = new Awareness().tick({
      ...empty,
      now: T0,
      uyeler: [member("calisan5", { yenileme: { time: T0 - 3 * min, kaynak: "acilis" } })],
      ledger: [open],
    });
    expect(recent).toMatchObject([{ tur: "yenilendi", acil: true, target: [null] }]);
    expect(recent[0]!.metin).toContain("#243");
    const old = new Awareness().tick({
      ...empty,
      now: T0,
      uyeler: [member("calisan5", { yenileme: { time: T0 - 30 * min, kaynak: "acilis" } })],
      ledger: [open],
    });
    expect(old).toEqual([]);
    // açık iş yoksa ilk görülen yenileme eskisi gibi sessiz
    const none = new Awareness().tick({
      ...empty,
      now: T0,
      uyeler: [member("calisan5", { yenileme: { time: T0 - 3 * min, kaynak: "acilis" } })],
      ledger: [],
    });
    expect(none).toEqual([]);
  });

  it("üye koordinatöre dönünce iş kapanır, bildirim gitmez", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [member("calisan6")] });
    // eski uzman adıyla verilen iş (arge → calisan6) aynı çalışana sayılır
    const assignment = { proje: null, mesaj: message("koordinator", "arge", T0) };
    f.tick({
      ...empty,
      now: T0 + 1000,
      uyeler: [member("calisan6", { busy: true })],
      assignments: [assignment],
    });
    f.tick({
      ...empty,
      now: T0 + 2 * min,
      uyeler: [member("calisan6")],
      memberMessages: [message("calisan6", "koordinator", T0 + 2 * min - 1000, "bitti")],
    });
    expect(f.durum().isler).toEqual([]);
    const o = f.tick({ ...empty, now: T0 + 10 * min, uyeler: [member("calisan6")] });
    expect(o.some((x) => x.tur === "donmedi")).toBe(false);
  });

  it("açık işte 20 dk çıktısız çalışan üye takılı bildirilir", () => {
    const f = new Awareness();
    f.tick({ ...empty, now: T0, uyeler: [member("calisan4", { busy: true })] });
    const assignment = { proje: null, mesaj: message("koordinator", "calisan4", T0) };
    f.tick({
      ...empty,
      now: T0 + 1000,
      uyeler: [member("calisan4", { busy: true })],
      assignments: [assignment],
    });
    const o = f.tick({
      ...empty,
      now: T0 + STUCK_MS + 2000,
      uyeler: [member("calisan4", { busy: true })],
    });
    expect(o.find((x) => x.tur === "takili")).toMatchObject({ acil: true, target: [null] });
  });

  it("güncelleme sonucu bir kez; başarısız acil ve yalnız genel oturuma; durum kalıcı (yeniden başlatma)", () => {
    const f = new Awareness();
    const g = {
      status: "geri_alindi",
      time: "2026-10-17T02:00:00Z",
      message: "sağlık kontrolü geçmedi",
      commit: "abc1234def",
    };
    const o = f.tick({ ...empty, now: T0, uyeler: [], guncelleme: g });
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ tur: "guncelleme", acil: true, target: [null] });
    expect(o[0]!.metin).toContain("rolled back (abc1234)");
    expect(f.tick({ ...empty, now: T0 + 5000, uyeler: [], guncelleme: g })).toEqual([]);
    // yeni süreç aynı kaydı tekrar bildirmez
    const f2 = new Awareness(f.durum());
    expect(f2.tick({ ...empty, now: T0 + 9000, uyeler: [], guncelleme: g })).toEqual([]);
    // ilk kez kurulan izleyici eski BAŞARILI kaydı bildirmez
    const f3 = new Awareness();
    expect(
      f3.tick({ ...empty, now: T0, uyeler: [], guncelleme: { status: "basarili", time: "x" } }),
    ).toEqual([]);
  });

  it("sağlık uyarısı çıkınca acil, kalkınca bilgi; main ilerleyince bilgi", () => {
    const f = new Awareness();
    const m = (sha: string) => ({ sistem: { sha, konu: "Add x", proje: "workspace" } });
    f.tick({ ...empty, now: T0, uyeler: [], mainler: m("aaa") });
    const c = f.tick({ ...empty, now: T0 + 1, uyeler: [], uyarilar: ["Arge terminal is closed"] });
    expect(c.map((o) => [o.tur, o.acil, o.target])).toEqual([["saglik", true, [null]]]);
    const k = f.tick({ ...empty, now: T0 + 2, uyeler: [], mainler: m("bbb") });
    expect(k.map((o) => [o.tur, o.acil])).toEqual([
      ["saglik_kalkti", false],
      ["birlesti", false],
    ]);
    expect(k[1]!.target).toEqual(["workspace"]);
  });

  it("aynı anda kapanan terminaller tek uyarı, açılınca tek bilgi; başka uyarılar ayrı kalır", () => {
    const f = new Awareness();
    const names = ["Pixel", "Byte", "Nova", "Luna", "Bolt", "Mochi"];
    const closed = names.map((a) => `${a} terminal is closed`);
    const other = "Terminal sunucusuna bağlanılamıyor";
    const c = f.tick({ ...empty, now: T0, uyeler: [], uyarilar: [...closed, other] });
    expect(c.map((o) => o.metin)).toEqual([
      `Health warning: 6 terminals closed: ${names.join(", ")}`,
      `Health warning: ${other}`,
    ]);
    const k = f.tick({ ...empty, now: T0 + 1, uyeler: [], uyarilar: [other] });
    expect(k.map((o) => o.metin)).toEqual([
      `Health warning cleared: 6 terminals closed: ${names.join(", ")}`,
    ]);
    // tek terminal: eskisi gibi kendi adıyla
    expect(warningGroup(["Nova terminal is closed"])).toEqual(["Nova terminal is closed"]);
  });
});

describe("farkındalık teslimi", () => {
  it("acil olaylar birleşip oturum başına tek bildirim; bilgi uyandırmaz, sonraki mesaja eklenir", () => {
    const outgoing: { proje: string | null; metin: string }[] = [];
    const t = new AwarenessSubmit({
      notify: (project, text) => (outgoing.push({ proje: project, metin: text }), true),
      openProjects: () => ["workspace"],
    });
    t.ekle([
      {
        tur: "basladi",
        metin: "Çalışan 1 işe başladı.",
        acil: false,
        target: ["hepsi"],
        zaman: T0,
      },
      {
        tur: "birlesti",
        metin: "sistem main'e alındı: abc1234 X",
        acil: false,
        target: ["hepsi"],
        zaman: T0,
      },
      { tur: "saglik", metin: "Sağlık uyarısı: X", acil: true, target: ["hepsi"], zaman: T0 },
      { tur: "saglik", metin: "Sağlık uyarısı: X", acil: true, target: ["hepsi"], zaman: T0 + 1 },
      { tur: "donmedi", metin: "Arge dönmedi", acil: true, target: [null], zaman: T0 + 2 },
    ]);
    expect(t.tick(T0 + 1000)).toBe(0); // birleştirme beklemesi
    expect(t.tick(T0 + MERGING_MS)).toBe(2);
    const general = outgoing.find((g) => g.proje === null)!;
    expect(general.metin.match(/Sağlık uyarısı: X/g)).toHaveLength(1);
    expect(general.metin).toContain("Arge dönmedi");
    expect(general.metin).toContain("sistem main'e alındı: abc1234 X");
    expect(general.metin).not.toContain("işe başladı"); // rutin olay iletilmez
    expect(outgoing.find((g) => g.proje === "workspace")!.metin).not.toContain("Arge dönmedi");
    // yalnız bilgi: bildirim yok, gizli bağlam bir kez
    t.ekle([
      {
        tur: "bosta",
        metin: "Çalışan 1 boşa düştü.",
        acil: false,
        target: [null],
        zaman: T0 + 5 * min,
      },
    ]);
    expect(t.tick(T0 + 10 * min)).toBe(0);
    expect(t.extraContext(null)).toBeNull(); // rutin olay: blok hiç eklenmez
  });

  it("rutin olaylar (başladı, boşa düştü, sistemin yenilemesi) elenir; kalanlar bir kez, blok yoksa null", () => {
    const t = new AwarenessSubmit({ notify: () => true, openProjects: () => [] });
    const info = (turn: Event["tur"], text: string, time: number): Event => ({
      tur: turn,
      metin: text,
      acil: false,
      target: [null],
      zaman: time,
    });
    t.ekle([
      info("basladi", "Byte işe başladı.", T0),
      info("bosta", "Byte boşa düştü.", T0 + min),
      info("yenilendi", "Nova terminali yenilendi (sistem: 05:00 günlük yenileme).", T0 + min),
    ]);
    expect(t.extraContext(null)).toBeNull();
    t.ekle([
      info("birlesti", "sistem main'e alındı: abc1234 Fix X", T0 + 2 * min),
      info("basladi", "Byte işe başladı.", T0 + 3 * min),
      info("guncelleme", "Canlı güncelleme başarılı (abc1234).", T0 + 4 * min),
      info("saglik_kalkti", "Sağlık uyarısı kalktı: X", T0 + 5 * min),
      info("birlesti", "sistem main'e alındı: abc1234 Fix X", T0 + 9 * min), // tekrar: araya başka satır girse de
    ]);
    const block = t.extraContext(null)!;
    const lines = block.split("\n").slice(1);
    expect(lines).toHaveLength(3);
    expect(block.match(/main'e alındı/g)).toHaveLength(1);
    expect(block).toContain("Canlı güncelleme başarılı");
    expect(block).toContain("Sağlık uyarısı kalktı: X");
    expect(block).not.toMatch(/başladı|boşa düştü|yenilendi/);
  });
});

describe("farkındalık teslimi: oturum yaşam döngüsü", () => {
  it("yalnız terminal yenilendi olaylarından oluşan bildirim sessiz; başka olay katılınca değil", () => {
    const outgoing: { proje: string | null; metin: string; sessiz: boolean | undefined }[] = [];
    const t = new AwarenessSubmit({
      notify: (project, text, silent) => (
        outgoing.push({ proje: project, metin: text, sessiz: silent }),
        true
      ),
      openProjects: () => [],
    });
    const refreshed = (time: number) => ({
      tur: "yenilendi" as const,
      metin: "Nova terminali yenilendi (Ali).",
      acil: true,
      target: [null],
      zaman: time,
    });
    t.ekle([refreshed(T0)]);
    t.tick(T0 + MERGING_MS);
    t.ekle([
      refreshed(T0 + min),
      { tur: "donmedi", metin: "Arge dönmedi", acil: true, target: [null], zaman: T0 + min },
    ]);
    t.tick(T0 + min + MERGING_MS);
    expect(outgoing.map((g) => g.sessiz)).toEqual([true, false]);
  });
});

describe("uçtan uca: döngü → koordinatör oturumu → durum dosyası → `ekip durum`", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "farkindalik-"));
    mkdirSync(join(dir, "veri", "ekip"), { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("koordinatörün verdiği iş dönmeyince oturuma tek sistem bildirimi düşer; komut durumu gösterir", () => {
    let now = T0;
    const roles = teamRoleList()
      .filter((r) => r.id !== "koordinator")
      .map((r) => ({
        id: r.id,
        label: r.label,
      }));
    const software = roles.find((r) => r.id === "calisan1")!;
    const memberEntries: MemberInstant[] = roles.map((r) => ({
      id: r.id,
      open: true,
      busy: false,
      lastOutputAt: T0,
    }));
    const set = (id: string, o: Partial<MemberInstant> & { action?: TeamAction }) =>
      Object.assign(
        memberEntries.find((u) => u.id === id)!,
        o,
      );
    const notifications: { proje: string | null; metin: string }[] = [];
    const general: SessionLike & { sent: TeamMessage[] } = {
      project: null,
      open: true,
      sent: [],
      messages() {
        return this.sent;
      },
      notify(text) {
        notifications.push({ proje: null, metin: text });
        return true;
      },
    };
    let update: { status: string; time: string; message?: string } | null = null;
    const file = awarenessPath(join(dir, "veri", "ekip"));
    const fresh = () =>
      new AwarenessLoop({
        dosya: file,
        roles: roles,
        bagli: () => true,
        members: () => memberEntries,
        memberMessages: () => [],
        oturumlar: () => [general],
        guncelleme: () => update,
        depolar: () => [],
        log: { warn: () => {}, error: () => {} },
        now: () => now,
      });
    let d = fresh();
    d.tick();
    // koordinatör yazilim'e iş verir; yazilim çalışır, boşa düşer, dönmez
    general.sent.push(message("koordinator", "calisan1", now, "Mobil terminal"));
    set("calisan1", { busy: true, lastOutputAt: now });
    now += 5000;
    d.tick();
    // koordinatör süreci yeniden başlar (canlı güncelleme): iş takibi dosyadan sürer
    d = fresh();
    d.tick();
    set("calisan1", { busy: false, lastOutputAt: now });
    now += 5000;
    d.tick();
    for (let i = 0; i < 40; i++) {
      now += 5000;
      d.tick();
    }
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.metin).toContain(
      `${software.label} seems to have finished the task ("Mobil terminal") but has not reported back to you`,
    );
    // gece geri alınan güncelleme
    update = {
      status: "geri_alindi",
      time: new Date(now).toISOString(),
      message: "sağlık kontrolü geçmedi",
    };
    set("calisan6", { busy: true, action: { kind: "onay", time: new Date(now).toISOString() } });
    for (let i = 0; i < 10; i++) {
      now += 5000;
      d.tick();
    }
    expect(notifications).toHaveLength(2);
    expect(notifications[1]!.metin).toContain("Live update rolled back");
    // kapalı terminal: 1 dk sürünce sağlık uyarısı
    set("calisan4", { open: false });
    for (let i = 0; i < WARNING_DELAY_MS / 5000 + 6; i++) {
      now += 5000;
      d.tick();
    }
    expect(notifications.at(-1)!.metin).toContain("terminal is closed");

    const status = readStatus(file)!;
    expect(status.uyeler.find((u) => u.id === "calisan6")!.durum).toBe("onay");
    expect(status.uyeler.find((u) => u.id === "calisan1")!.isler[0]!.ozet).toBe("Mobil terminal");
    expect(status.sonGuncelleme?.status).toBe("geri_alindi");

    // `ekip durum`un yazdığı metin (aynı işlev; gerçek komut girişi aşağıdaki ayrı testte)
    const output = statusText(readStatus(file)!, () => null);
    expect(output).toContain(`${software.label} (@calisan1): idle`);
    expect(output).toContain("task: Mobil terminal");
    expect(output).toContain("AWAITING APPROVAL");
    expect(output).toContain("terminal is closed");
    expect(output).toContain("Last live update: geri_alindi");
  });

  it("terminal yenilenince: Ali'ninki koordinatöre hemen, sistemin kendiliğindeki bilgi; `ekip durum`da ikisi ayrı", () => {
    let now = T0;
    const roles = teamRoleList()
      .filter((r) => r.id !== "koordinator")
      .map((r) => ({
        id: r.id,
        label: r.label,
      }));
    const memberEntries: MemberInstant[] = roles.map((r) => ({
      id: r.id,
      open: true,
      busy: false,
      lastOutputAt: T0,
    }));
    const notifications: string[] = [];
    const general: SessionLike = {
      project: null,
      open: true,
      messages: () => [],
      notify: (text) => (notifications.push(text), true),
    };
    const file = awarenessPath(join(dir, "veri", "ekip"));
    const d = new AwarenessLoop({
      dosya: file,
      roles: roles,
      bagli: () => true,
      members: () => memberEntries,
      memberMessages: () => [],
      oturumlar: () => [general],
      guncelleme: () => null,
      depolar: () => [],
      log: { warn: () => {}, error: () => {} },
      now: () => now,
    });
    // açılıştan önceki yenileme bildirilmez
    memberEntries[0]!.yenileme = { time: T0 - 60_000, kaynak: "kullanici" };
    d.tick();
    expect(notifications).toEqual([]);

    // Ali arayüzden calisan3'ü yeniler: aynı tikte (birleştirme beklemesi yok) tek bildirim
    now += 1000;
    memberEntries[2]!.yenileme = { time: now, kaynak: "kullanici" };
    d.tick();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toContain(`${roles[2]!.label} terminal was refreshed (Ali).`);
    d.tick();
    expect(notifications).toHaveLength(1); // aynı yenileme bir kez

    // sistemin 150k sıfırlaması ve `ekip sifirla`: uyandırmaz, koordinatörün mesajına da eklenmez (rutin);
    // `ekip durum`da görünür
    now += 1000;
    memberEntries[3]!.yenileme = { time: now, kaynak: "sifirlama" };
    memberEntries[4]!.yenileme = { time: now, kaynak: "ekip_sifirla" };
    for (let i = 0; i < 6; i++) {
      now += 5000;
      d.tick();
    }
    expect(notifications).toHaveLength(1);
    expect(d.teslim.extraContext(null)).toBeNull();

    const output = statusText(readStatus(file)!, () => null);
    expect(output).toContain(`${roles[2]!.label} terminal was refreshed (Ali).`);
    expect(output).toContain(`${roles[3]!.label} terminal was refreshed (system:`);
  });

  // Gerçek `ekip durum` (bin/ekip ile aynı giriş): durum dosyasını okuyup yazdırır. Süre tsx'in soğuk
  // açılışı (yükte uzar); beklenen bir koşul yok, bu yüzden üst sınır yalnız bu testte geniş.
  it("canlı güncelleme hatası ve sağlık uyarısı yalnız Genel oturuma; açık proje oturumlarına düşmez", () => {
    let now = T0;
    const notifications: { proje: string | null; metin: string }[] = [];
    const session = (project: string | null): SessionLike => ({
      project,
      open: true,
      messages: () => [],
      notify: (text) => (notifications.push({ proje: project, metin: text }), true),
    });
    const sessions = [session(null), session("robot-projesi"), session("cad-projesi")];
    let update: { status: string; time: string; message?: string } | null = null;
    let warnings: string[] = [];
    const d = new AwarenessLoop({
      dosya: awarenessPath(join(dir, "veri", "ekip")),
      roles: [{ id: "calisan1", label: "Çalışan 1" }],
      bagli: () => true,
      members: () => [{ id: "calisan1", open: true, busy: false, lastOutputAt: T0 }],
      memberMessages: () => [],
      extraWarnings: () => warnings,
      oturumlar: () => sessions,
      guncelleme: () => update,
      depolar: () => [],
      log: { warn: () => {}, error: () => {} },
      now: () => now,
    });
    d.tick();
    update = { status: "basarisiz", time: new Date(now).toISOString(), message: "testler düştü" };
    warnings = ["Claude Code otomatik güncelleme: 0.3.333 kurulamıyor"];
    for (let i = 0; i < (WARNING_DELAY_MS + 3 * MERGING_MS) / 5000; i++) {
      now += 5000;
      d.tick();
    }
    expect(notifications.length).toBeGreaterThan(0);
    expect(notifications.every((n) => n.proje === null)).toBe(true);
    const all = notifications.map((n) => n.metin).join("\n");
    expect(all.match(/Live update failed/g)).toHaveLength(1);
    expect(all).toContain("Health warning: Claude Code");
    // kalkan uyarı ve sonraki mesaja eklenen bilgi de proje oturumlarına gitmez
    warnings = [];
    now += 5000;
    d.tick();
    expect(d.teslim.extraContext("robot-projesi")).toBeNull();
    expect(d.teslim.extraContext("cad-projesi")).toBeNull();
    expect(d.teslim.extraContext(null)).toContain("Health warning cleared");
  });

  it("süren uyarı yeniden başlatmada (canlı güncelleme) kalkıp yeniden açılmaz", () => {
    let now = T0;
    const file = awarenessPath(join(dir, "veri", "ekip"));
    const warning = "Claude Code otomatik güncelleme: 0.3.333 üst üste kurulamıyor (EPERM)";
    const fresh = () =>
      new AwarenessLoop({
        dosya: file,
        roles: [{ id: "calisan1", label: "Çalışan 1" }],
        bagli: () => true,
        members: () => [{ id: "calisan1", open: true, busy: false, lastOutputAt: T0 }],
        memberMessages: () => [],
        extraWarnings: () => [warning],
        oturumlar: () => [],
        guncelleme: () => null,
        depolar: () => [],
        log: { warn: () => {}, error: () => {} },
        now: () => now,
      });
    const health = () =>
      readStatus(file)!
        .sonOlaylar.filter((o) => o.tur.startsWith("saglik"))
        .map((o) => o.tur);
    let d = fresh();
    d.tick();
    now += WARNING_DELAY_MS;
    d.tick();
    expect(health()).toEqual(["saglik"]);
    for (let i = 0; i < 2; i++) {
      d = fresh(); // koordinatör yeniden başlar
      now += 5000;
      d.tick();
      now += WARNING_DELAY_MS;
      d.tick();
    }
    expect(health()).toEqual(["saglik"]);
    expect(readStatus(file)!.uyarilar).toEqual([warning]);
  });

  it("gerçek `ekip durum` komutu durum dosyasını okuyup yazdırır", async () => {
    const file = awarenessPath(join(dir, "veri", "ekip"));
    const d = new AwarenessLoop({
      dosya: file,
      roles: [{ id: "calisan1", label: "Çalışan 1" }],
      bagli: () => true,
      members: () => [{ id: "calisan1", open: true, busy: false, lastOutputAt: T0 }],
      memberMessages: () => [],
      oturumlar: () => [],
      guncelleme: () => null,
      depolar: () => [],
      log: { warn: () => {}, error: () => {} },
      now: () => T0,
    });
    d.tick();
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        resolve(repoRoot, "node_modules", "tsx", "dist", "cli.mjs"),
        resolve(repoRoot, "apps", "coordinator", "src", "cli", "team.ts"),
        "durum",
      ],
      {
        // Bütün zorunlu yollar geçici dizinde: ekip dışı kabukta (ör. Ali'nin PowerShell'i) ve .env'siz
        // worktree'de loadEnv eksik değişkenle düşmesin, ekip terminalinde de canlı yollara bağlanmasın.
        env: {
          ...process.env,
          WORKSPACE_ROOT: dir,
          DB_PATH: join(dir, "veri", "workspace.db"),
          WORKTREE_DIR: join(dir, "wt"),
          LOG_DIR: join(dir, "logs"),
        },
        encoding: "utf8",
      },
    );
    expect(stdout).toContain("Çalışan 1 (@calisan1): idle");
  }, 60_000);
});
