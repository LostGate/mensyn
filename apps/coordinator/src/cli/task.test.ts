// `is` komutu: teslim bloğu denetimi, deftere yazım, SendMessage girdisinin adresi ve etiketi.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readLedger, assignTask } from "../team/task-ledger";
import { MESSAGE_MAX, run, unlabeled, auditSubmitBlock, type Environment } from "./task";

let dir: string;
let out: string[];
let err: string[];
let stdin: string;
const environment = (role: string | null = "calisan1"): Environment => ({
  stateDir: dir,
  rol: role,
  now: () => 5000,
  stdin: () => stdin,
  out: (s) => out.push(s),
  err: (s) => err.push(s),
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "is-cli-"));
  out = [];
  err = [];
  stdin = "";
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const BLOCK = [
  "Bitti: iş defteri · Dosyalar: a.ts",
  "Kanıt: npm test → 42/42 geçti",
  "Öz puan: 4/5 · Eksik: yok · Özgünlük: x",
].join("\n");

const ver = (coordinator: string, project: string | null, role = "calisan1") =>
  assignTask(dir, {
    role: role,
    coordinator: coordinator,
    project: project,
    topic: "k",
    repo: "sistem",
    followUp: false,
    time: 1000,
  });

describe("teslim bloğu denetimi", () => {
  it("zorunlu satırlar", () => {
    expect(auditSubmitBlock(BLOCK)).toEqual([]);
    expect(auditSubmitBlock("Bitti: x\nKanit: y\nÖz puan: 4,5/5")).toEqual([]);
    expect(auditSubmitBlock("bitti")).toEqual(["Done:", "Evidence:", "Self-score: <n>/5"]);
    expect(auditSubmitBlock("Bitti: x\nKanıt:\nÖz puan: 9/5")).toEqual([
      "Evidence:",
      "Self-score: <n>/5",
    ]);
    expect(auditSubmitBlock("  ")).toHaveLength(3);
  });

  it("İngilizce teslim bloğu da geçer (dil geçişi #142)", () => {
    expect(
      auditSubmitBlock(
        "Done: x · Files: a.md\nEvidence: npm test → ok\nSelf-score: 4/5 · Gaps: none",
      ),
    ).toEqual([]);
    expect(auditSubmitBlock("Done: x\nEvidence: y\nSelf score: 4.5/5")).toEqual([]);
    expect(auditSubmitBlock("Done: x\nEvidence:\nSelf-score: 6/5")).toEqual([
      "Evidence:",
      "Self-score: <n>/5",
    ]);
  });

  it("baştaki etiketler atılır", () => {
    expect(unlabeled("[robot-projesi] [#3] Bitti: x")).toBe("Bitti: x");
    expect(unlabeled("Bitti: [a] x")).toBe("Bitti: [a] x");
  });
});

describe("is teslim", () => {
  it("işi veren proje koordinatörüne, [proje] [#no] etiketiyle; defter teslim olur", () => {
    ver("koordinator-robot-projesi", "robot-projesi");
    expect(run(["teslim", "--json", BLOCK], environment())).toBe(0);
    expect(JSON.parse(out[0]!)).toEqual({
      no: 1,
      to: "koordinator-robot-projesi",
      message: `[robot-projesi] [#1] ${BLOCK}`,
    });
    expect(readLedger(dir).tasks[0]).toMatchObject({
      status: "teslim",
      result: BLOCK,
      updatedAt: 5000,
    });
  });

  it("genel koordinatörün işi: koordinator + [workspace]; stdin ve dosyadan okur, eski etiketi atar", () => {
    ver("koordinator", "workspace");
    stdin = `[workspace] ${BLOCK}`;
    expect(run(["teslim"], environment())).toBe(0);
    expect(out[0]).toBe("Task #1 recorded in the ledger as delivered.");
    expect(JSON.parse(out[2]!)).toEqual({
      to: "koordinator",
      message: `[workspace] [#1] ${BLOCK}`,
    });
    const f = join(dir, "blok.txt");
    writeFileSync(f, BLOCK);
    out = [];
    expect(run(["teslim", "--dosya", f, "--json", "--no", "#1"], environment())).toBe(0);
    expect(JSON.parse(out[0]!).message).toBe(`[workspace] [#1] ${BLOCK}`);
  });

  it("projesiz iş: etiket yalnız [#no]; deneme önekli ad aynen", () => {
    ver("deneme-koordinator", null);
    run(["teslim", "--json", BLOCK], environment());
    expect(JSON.parse(out[0]!)).toMatchObject({
      to: "deneme-koordinator",
      message: `[#1] ${BLOCK}`,
    });
  });

  it("eksik blok, rol yok, iş yok, başka rolün işi: hata kodu, defter değişmez", () => {
    expect(run(["teslim", "Bitti: x"], environment())).toBe(1);
    expect(err.at(-1)).toMatch(/Evidence:.*Self-score/);
    expect(run(["teslim", BLOCK], environment(null))).toBe(1);
    expect(err.at(-1)).toMatch(/WORKSPACE_ROLE/);
    expect(run(["teslim", BLOCK], environment())).toBe(2);
    expect(err.at(-1)).toMatch(/no recorded task/);
    ver("koordinator", "workspace", "calisan2");
    expect(run(["teslim", "--no", "1", BLOCK], environment())).toBe(2);
    expect(readLedger(dir).tasks[0]!.status).toBe("verildi");
    expect(run(["teslim", "--no", "abc", BLOCK], environment())).toBe(1);
  });

  it("1200 karakteri aşan blok reddedilir, kısaltma istenir; sınırdaki blok geçer", () => {
    ver("koordinator", "workspace");
    const padding = (n: number) => `${BLOCK}\n${"x".repeat(n - BLOCK.length - 1)}`;
    expect(run(["teslim", padding(MESSAGE_MAX + 1)], environment())).toBe(1);
    expect(err.at(-1)).toMatch(
      /is too long: 1201 characters \(limit 1200\).*put the details in a file.*only its path/,
    );
    expect(readLedger(dir).tasks[0]!.status).toBe("verildi");
    expect(out).toHaveLength(0);
    // Türkçe harfler bayt değil karakter sayılır; baştaki etiket sayılmaz.
    const full = `${BLOCK}\n${"ş".repeat(MESSAGE_MAX - BLOCK.length - 1)}`;
    expect(run(["teslim", `[workspace] [#1] ${full}`], environment())).toBe(0);
    expect(readLedger(dir).tasks[0]!.status).toBe("teslim");
  });

  it("--rol eski uzman adını çevirir", () => {
    ver("koordinator", "workspace", "calisan2");
    expect(run(["teslim", "--rol", "yazilim2", "--json", BLOCK], environment(null))).toBe(0);
  });

  it("Referans ve Çıta satırlı blok göz kaydı istemeden geçer, Göz satırı eklenmez (göz kaldırıldı)", () => {
    ver("koordinator", "workspace");
    const image = [
      "Bitti: kapak render · Dosyalar: teslim/kapak.png",
      "Kanıt: render → C:\\Workspace\\veri\\gecici\\kapak\\onizleme\\kapak.png",
      "Referans: render/urun · Canlı örnek: yok",
      "Çıta: 9/9 geçti · 0 bekliyor · 0 uygulanmaz → C:\\Workspace\\veri\\gecici\\kapak\\cita.md",
      "Öz puan: 4/5 · Eksik: yok · Özgünlük: x",
    ].join("\n");
    expect(run(["teslim", "--json", image], environment())).toBe(0);
    expect(err).toEqual([]);
    const is = readLedger(dir).tasks[0]!;
    expect(is.status).toBe("teslim");
    expect(is.result).toBe(image);
    expect(out.join("\n")).not.toMatch(/Göz:/);
  });
});

describe("is ara / soru / onay / durum", () => {
  it("ara yalnız deftere yazılır (mesaj yok); soru doğru adrese hazırlanır", () => {
    ver("koordinator-cad-projesi", "cad-projesi");
    expect(run(["ara", "--json", "ilk", "taslak", "bitti"], environment())).toBe(0);
    expect(JSON.parse(out[0]!)).toEqual({ no: 1, status: "calisiyor", send: false });
    expect(readLedger(dir).tasks[0]).toMatchObject({
      status: "calisiyor",
      interimStatus: "ilk taslak bitti",
    });
    expect(run(["soru", "--json", "Renk hangisi?"], environment())).toBe(0);
    expect(JSON.parse(out[1]!).message).toBe("[cad-projesi] [#1] Question: Renk hangisi?");
    expect(readLedger(dir).tasks[0]).toMatchObject({
      status: "bekliyor",
      interimStatus: "Renk hangisi?",
    });
    expect(run(["ara"], environment())).toBe(1);
    expect(run(["ara", "a".repeat(MESSAGE_MAX + 1)], environment())).toBe(1);
    expect(err.at(-1)).toMatch(/Progress update is too long/);
    expect(out).toHaveLength(2);
  });

  it("onay teslimi kapatır; durum listesi açık + teslim edilmiş işleri gösterir", () => {
    ver("koordinator", "workspace");
    ver("koordinator", "workspace", "calisan2");
    run(["teslim", BLOCK], environment());
    out = [];
    expect(run(["durum"], environment())).toBe(0);
    expect(out).toHaveLength(2);
    expect(out[1]).toMatch(
      /^#1 calisan1 · delivered · from koordinator · workspace · k · .* — Bitti: iş defteri/,
    );
    expect(run(["onay", "#1"], environment())).toBe(0);
    expect(run(["onay", "1"], environment())).toBe(2);
    out = [];
    run(["durum"], environment());
    expect(out).toHaveLength(1);
    out = [];
    run(["durum", "--hepsi", "--json"], environment());
    expect(JSON.parse(out.join("\n")).tasks.map((i: { status: string }) => i.status)).toEqual([
      "verildi",
      "onay",
    ]);
  });

  it("kapat: teslimsiz işi nedenle kapatır, kayıt kalır; ara durum artık yazılamaz (Pixel #244)", () => {
    ver("koordinator-koyun-coin", "koyun-coin");
    // `task approve` teslim edilmemiş işi kapatamıyordu: kapatma yolu yoktu
    expect(run(["onay", "1"], environment())).toBe(2);
    expect(run(["kapat", "1"], environment())).toBe(1);
    expect(err.at(-1)).toBe('usage: task close <no> "<reason>"');
    expect(
      run(["kapat", "#1", "branch", "already", "in", "main", "(a944c47)"], environment()),
    ).toBe(0);
    expect(out.at(-1)).toBe("Task #1 closed without delivery: branch already in main (a944c47)");
    const k = readLedger(dir).tasks[0]!;
    expect(k).toMatchObject({
      status: "kapatildi",
      closedAt: 5000,
      result: "closed by the coordinator: branch already in main (a944c47)",
    });
    expect(run(["kapat", "1", "tekrar"], environment())).toBe(2);
    expect(err.at(-1)).toBe("#1 is already closed");
    expect(run(["ara", "devam ediyorum"], environment())).toBe(2);
    expect(err.at(-1)).toMatch(/^#1 was closed by the coordinator/);
    out = [];
    run(["durum", "--hepsi"], environment());
    expect(out[0]).toMatch(/^#1 calisan1 · closed · .* — closed by the coordinator: branch/);
    expect(run(["kapat", "9", "yok"], environment())).toBe(2);
  });

  it("boş defter ve bilinmeyen komut", () => {
    expect(run(["durum"], environment())).toBe(0);
    expect(out[0]).toMatch(/No open tasks/);
    expect(run(["yok"], environment())).toBe(1);
    expect(run([], environment())).toBe(0);
  });
});

describe("is ara --adim", () => {
  const stepped = () =>
    assignTask(dir, {
      role: "calisan1",
      coordinator: "koordinator",
      project: "workspace",
      topic: "k",
      repo: "sistem",
      followUp: false,
      steps: ["a", "b", "c"],
      time: 1000,
    });
  const states = () => readLedger(dir).tasks[0]!.steps!.map((a) => a.status);

  it("numarasız ara sonuç sıradaki adıma geçer", () => {
    stepped();
    expect(run(["ara", "a bitti"], environment())).toBe(0);
    expect(states()).toEqual(["bitti", "suruyor", "bekliyor"]);
  });

  it("ara çıktısı SendMessage girdisi vermez, mesaj göndermemeyi söyler", () => {
    stepped();
    expect(run(["ara", "a bitti"], environment())).toBe(0);
    expect(out.join("\n")).not.toMatch(/SendMessage|"to"/);
    expect(out.at(-1)).toContain("Do not message the coordinator");
  });

  it("--adim n o adıma kadar bitirir; teslim hepsini bitirir", () => {
    stepped();
    expect(run(["ara", "--adim", "2", "ikisi bitti"], environment())).toBe(0);
    expect(states()).toEqual(["bitti", "bitti", "suruyor"]);
    expect(run(["teslim", BLOCK], environment())).toBe(0);
    expect(states()).toEqual(["bitti", "bitti", "bitti"]);
  });

  it("geçersiz adım numarası reddedilir, defter değişmez", () => {
    stepped();
    expect(run(["ara", "--adim", "x", "metin"], environment())).toBe(1);
    expect(err.join(" ")).toContain("invalid step number");
    expect(states()).toEqual(["suruyor", "bekliyor", "bekliyor"]);
  });
});
