// alan 12: iş defteri, sahipler dosyası ve yönlendirme günlüğü eski (Türkçe) anahtarlarla okunur; yazım
// eski ve yeni anahtarları birlikte taşır (eski kanca/CLI ve geri alma).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assignTask, ledgerPath, readLedger, writeStatus } from "./task-ledger";
import {
  readRedirects,
  readTaskOwners,
  redirectLog,
  saveTaskOwner,
  taskOwnerFile,
} from "./task-owner";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "defter-eski-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const OLD_LEDGER = {
  surum: 1,
  sonNo: 7,
  isler: [
    {
      no: 7,
      rol: "calisan1",
      koordinator: "koordinator",
      proje: "workspace",
      konu: "konu-x",
      depo: "sistem",
      durum: "calisiyor",
      verildi: 1000,
      guncellendi: 2000,
      sonuc: null,
      araDurum: "yarisi bitti",
      devirNotu: null,
      adimlar: [{ metin: "birinci", durum: "suruyor" }],
      baslik: "Başlık",
    },
  ],
};

describe("iş defteri eski biçimi", () => {
  it("eski anahtarlı defteri yeni alanlarla okur", () => {
    writeFileSync(ledgerPath(dir), JSON.stringify(OLD_LEDGER));
    const d = readLedger(dir);
    expect(d.lastNo).toBe(7);
    expect(d.tasks[0]).toMatchObject({
      no: 7,
      role: "calisan1",
      coordinator: "koordinator",
      project: "workspace",
      topic: "konu-x",
      repo: "sistem",
      status: "calisiyor",
      givenAt: 1000,
      updatedAt: 2000,
      interimStatus: "yarisi bitti",
      title: "Başlık",
      steps: [{ text: "birinci", status: "suruyor" }],
    });
  });

  it("yazım yeni ve eski anahtarları birlikte taşır; geri okununca aynı", () => {
    writeFileSync(ledgerPath(dir), JSON.stringify(OLD_LEDGER));
    writeStatus(dir, { role: "calisan1", status: "bekliyor", text: "soru?", time: 3000 });
    const raw = JSON.parse(readFileSync(ledgerPath(dir), "utf8"));
    expect(raw.tasks[0]).toMatchObject({
      status: "bekliyor",
      interimStatus: "soru?",
      updatedAt: 3000,
    });
    expect(raw.isler[0]).toMatchObject({
      durum: "bekliyor",
      araDurum: "soru?",
      guncellendi: 3000,
      rol: "calisan1",
    });
    expect(raw.isler[0].adimlar[0]).toMatchObject({ metin: "birinci" });
    expect(raw.lastNo).toBe(7);
    expect(raw.sonNo).toBe(7);
    expect(readLedger(dir).tasks[0]!.status).toBe("bekliyor");
  });

  it("yeni iş numarası eski sürecin yazdığı sonNo'dan devam eder", () => {
    writeFileSync(ledgerPath(dir), JSON.stringify(OLD_LEDGER));
    const r = assignTask(dir, {
      role: "calisan2",
      coordinator: "koordinator",
      project: null,
      topic: null,
      repo: null,
      followUp: false,
      time: 5000,
    });
    expect(r.task.no).toBe(8);
  });

  it("eski süreç yalnız eski diziyi güncellediyse daha taze olan kayıt kazanır", () => {
    assignTask(dir, {
      role: "calisan1",
      coordinator: "koordinator",
      project: null,
      topic: null,
      repo: null,
      followUp: false,
      time: 10,
    });
    const raw = JSON.parse(readFileSync(ledgerPath(dir), "utf8"));
    raw.isler[0].durum = "teslim"; // eski kanca yalnız eski diziyi değiştirir
    raw.isler[0].guncellendi = 99;
    raw.sonNo = 1;
    writeFileSync(ledgerPath(dir), JSON.stringify(raw));
    const t = readLedger(dir).tasks[0]!;
    expect(t.status).toBe("teslim");
    expect(t.updatedAt).toBe(99);
  });
});

describe("sahipler dosyası ve yönlendirme günlüğü", () => {
  it("eski anahtarlı sahipleri okur; yazım iki anahtar kümesiyle", () => {
    writeFileSync(
      taskOwnerFile(dir),
      JSON.stringify({
        calisan1: { koordinator: "koordinator", proje: "workspace", konu: null, zaman: 5 },
      }),
    );
    expect(readTaskOwners(dir).calisan1).toEqual({
      coordinator: "koordinator",
      project: "workspace",
      topic: null,
      time: 5,
    });
    saveTaskOwner(dir, "calisan2", {
      coordinator: "koordinator-x",
      project: "x",
      topic: "t",
      time: 9,
    });
    const raw = JSON.parse(readFileSync(taskOwnerFile(dir), "utf8"));
    expect(raw.calisan2).toMatchObject({
      coordinator: "koordinator-x",
      koordinator: "koordinator-x",
      project: "x",
      proje: "x",
      topic: "t",
      konu: "t",
      time: 9,
      zaman: 9,
    });
  });

  it("eski anahtarlı yönlendirme satırlarını okur", () => {
    writeFileSync(
      redirectLog(dir),
      JSON.stringify({
        ts: 1,
        rol: "calisan1",
        tur: "yonlendirildi",
        eski: "koordinator",
        yeni: "koordinator-x",
        neden: "is-no",
        imza: "3:4",
      }) + "\n",
    );
    expect(readRedirects(dir)[0]).toMatchObject({
      role: "calisan1",
      kind: "yonlendirildi",
      from: "koordinator",
      to: "koordinator-x",
      reason: "is-no",
      signature: "3:4",
    });
  });
});
