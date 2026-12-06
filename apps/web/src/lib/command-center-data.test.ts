import { describe, expect, it } from "vitest";
import type { TeamActivity, MeetingPending, PathMap, PathRecord } from "@workspace/db";
import type { CourseTask, TopicRecord } from "@workspace/shared";
import type { ApprovalCardView } from "./command-center-types";
import {
  RESULT_WINDOW_MS,
  gatherTimeline,
  gatherIncoming,
  incomingIdentity,
  gatherChart,
  projectRows,
} from "./command-center-data";

const NOW = Date.parse("2026-12-03T13:40:00Z");
const HOURS = 3_600_000;
const projects = [
  {
    slug: "robot-projesi",
    name: "Sample Robotics",
    color: "blue",
    repoPath: "C:\\Workspace\\projeler\\robot-projesi",
  },
  { slug: "workspace", name: "Workspace", color: "purple", repoPath: "C:\\Workspace\\sistem" },
];

const is = (o: Partial<CourseTask> & { no: number }): CourseTask => ({
  role: "calisan1",
  project: "workspace",
  topic: null,
  repo: null,
  status: "onay",
  givenAt: NOW - 3 * HOURS,
  updatedAt: NOW - HOURS,
  interimStatus: null,
  ...o,
});

const question: MeetingPending = {
  kind: "soru",
  anahtar: "soru:calisan2",
  time: new Date(NOW - 25 * 60_000).toISOString(),
  project: "robot-projesi",
  sender: { id: "calisan2", name: "Byte" },
  summary: "Videolar 1440p yüklensin mi?",
  role: "calisan2",
  text: "Videolar 1440p yüklensin mi?",
};

const decision: PathRecord = {
  id: "robot-projesi:k2",
  project: "robot-projesi",
  asamaSira: null,
  kind: "karar",
  text: "3501 başlığı ve yönü",
  kaynak: "durum.md 2026-11-29",
  olusturuldu: new Date(NOW - 4 * 24 * HOURS).toISOString(),
  kapandi: null,
};

describe("gelenDerle", () => {
  const base = {
    projeler: projects,
    bekleyenler: [question],
    kayitlar: [decision],
    defter: [],
    now: NOW,
  };

  it("kararı bekleyenler önce, sonra biten sonuçlar; her grupta en yeni önce", () => {
    const g = gatherIncoming({
      ...base,
      isler: [is({ no: 131, result: "Bitti: sohbet kaydırma düzeldi · Dosyalar: x" })],
    });
    expect(g.map((o) => [o.tur, o.grup])).toEqual([
      ["soru", "karar"],
      ["karar", "karar"],
      ["sonuc", "bilgi"],
    ]);
    expect(g[0]!.kim).toEqual({ rol: "calisan2", ad: "Byte" });
    expect(g[0]!.alt).toEqual(["Sample Robotics", "Byte soruyor"]);
    expect(g[0]!.bekleyen).toBe(question);
    expect(g[2]!.baslik).toBe("sohbet kaydırma düzeldi");
    expect(g[1]!.kaynak).toEqual({ tip: "yol", id: "robot-projesi:k2" });
  });

  it("sonuç 24 saatten eskiyse ve bayat kapanmayan yarıda iş gelen kutusuna düşmez", () => {
    const g = gatherIncoming({
      ...base,
      bekleyenler: [],
      kayitlar: [],
      isler: [
        is({ no: 1, deliveredAt: NOW - RESULT_WINDOW_MS - 1 }),
        is({ no: 2, status: "yarida" }),
        is({ no: 3, status: "yarida", staleClosedAt: NOW - HOURS }),
      ],
    });
    expect(g.map((o) => [o.anahtar, o.tur])).toEqual([["is:3", "takildi"]]);
  });

  it("ertelenen ya da kapatılan satır konu defterinden süzülür", () => {
    const ledger: TopicRecord[] = [
      {
        identity: incomingIdentity("yol:robot-projesi:k2"),
        kind: "not",
        text: decision.text,
        source: "gelen",
        status: "kapandi",
        time: new Date(NOW).toISOString(),
      },
    ];
    const g = gatherIncoming({ ...base, defter: ledger, isler: [] });
    expect(g.map((o) => o.anahtar)).toEqual(["soru:calisan2"]);
  });

  it("onay kartının başlığından numara atılır, eylem kaynakta kalır", () => {
    const card: MeetingPending = {
      kind: "onay-karti",
      anahtar: "kart:x",
      time: new Date(NOW).toISOString(),
      project: "workspace",
      sender: { id: "calisan4", name: "Luna" },
      summary: "#166 Sohbet ekranı",
      kartId: "x",
      no: 166,
      action: "birlestir",
      risk: 1,
      status: "bekliyor",
      description: null,
    };
    const [o] = gatherIncoming({ ...base, bekleyenler: [card], kayitlar: [], isler: [] });
    expect(o!.baslik).toBe("Sohbet ekranı");
    expect(o!.kaynak).toEqual({ tip: "kart", id: "x", no: 166, eylem: "birlestir" });
    expect(o!.bekleyen).toBeUndefined();
    expect(o!.kart).toBeUndefined();
  });

  it("onay kartı öğesi kartın görünümünü taşır; başlık kartın tam başlığıdır", () => {
    const card: MeetingPending = {
      kind: "onay-karti",
      anahtar: "onay:x",
      time: new Date(NOW).toISOString(),
      project: "workspace",
      sender: { id: "calisan1", name: "Pixel" },
      summary: "Kısaltılmış başl…",
      kartId: "x",
      no: 196,
      action: "birlestir",
      risk: 1,
      status: "bekliyor",
      description: "Tek cümle",
    };
    const title = "Bağlam halkası ve dökümü artık hep canlı, çalışan meşgulken de güncelleniyor";
    const view: ApprovalCardView = {
      id: "x",
      no: 196,
      title,
      summary: "Çalışan meşgulken de kartın bağlam halkası her adımda güncelleniyor.",
      project: "workspace",
      createdAt: new Date(NOW).toISOString(),
      status: "bekliyor",
      action: "birlestir",
      risk: 1,
      role: "calisan1",
      branch: "calisan1/baglam-canli",
      commit: null,
      rationale: null,
      alternatives: [],
      technical: null,
      corrections: [],
      publishCommand: null,
      result: null,
      note: null,
      gorseller: [{ src: "/api/approval-cards/x/preview", tur: "gorsel" }],
      once: null,
      adres: null,
      previewPath: null,
      degisiklik: { dosya: 18, ekleme: 977, silme: 140 },
    };
    const [o] = gatherIncoming({
      ...base,
      bekleyenler: [card],
      kayitlar: [],
      isler: [],
      kartlar: new Map([["x", view]]),
    });
    expect(o!.baslik).toBe(title);
    expect(o!.kart).toBe(view);
    expect(o!.kaynak).toEqual({ tip: "kart", id: "x", no: 196, eylem: "birlestir" });
  });
});

const map = (project: string, closed: boolean[], inProgress = true): PathMap => ({
  project: project,
  hedef: "hedef",
  asamalar: [
    {
      id: `${project}:1`,
      sira: 1,
      name: "Temel",
      olcut: null,
      sahip: "ekip",
      status: inProgress ? "suruyor" : "sirada",
      basladi: null,
      done: null,
      sonHareket: null,
      items: closed.map((k, i) => ({
        id: `${project}:1.${i + 1}`,
        sira: i + 1,
        text: `m${i}`,
        kapali: k,
        done: k ? new Date(NOW - (i + 1) * 24 * HOURS).toISOString() : null,
        isNo: null,
      })),
    },
  ],
});

describe("projeSatirlari", () => {
  const p = [
    { slug: "robot-projesi", name: "Sample Robotics", accentColor: "blue" },
    { slug: "workspace", name: "Workspace", accentColor: "purple" },
    { slug: "cad-projesi", name: "CAD Project", accentColor: "green" },
  ];
  const team: TeamActivity = {
    updated: new Date(NOW).toISOString(),
    members: {
      calisan5: {
        open: true,
        running: true,
        lastOutput: null,
        task: { title: "Gündem", project: "workspace", time: new Date(NOW - HOURS).toISOString() },
      },
    },
  } as unknown as TeamActivity;

  it("durum önceliği: takıldı > karar > yolunda; haritasız proje 'yok'", () => {
    const stuck: PathRecord = {
      ...decision,
      id: "workspace:k1",
      project: "workspace",
      kind: "takildi",
      text: "izin",
    };
    const s = projectRows({
      projeler: p,
      tanimlar: projects,
      haritalar: [map("robot-projesi", [true, false]), map("workspace", [true, true, false, false])],
      kayitlar: [decision, stuck],
      ekip: team,
      bekleyenler: [],
      isler: [],
    });
    expect(s.map((x) => [x.slug, x.durum, x.oran])).toEqual([
      ["robot-projesi", "karar", 0.5],
      ["workspace", "takildi", 0.5],
      ["cad-projesi", "yok", null],
    ]);
    expect(s[1]!.durumMetni).toBe("izin");
    expect(s[1]!.ekip).toEqual([{ rol: "calisan5", ad: expect.any(String), durum: "calisiyor" }]);
    expect(s[0]!.asama).toEqual({ sira: 1, ad: "Temel", sayi: 1 });
  });

  it("sürmekte aşaması olmayan harita 'başlamadı'", () => {
    const [s] = projectRows({
      projeler: p.slice(0, 1),
      tanimlar: projects,
      haritalar: [map("robot-projesi", [false], false)],
      kayitlar: [],
      ekip: null,
      bekleyenler: [],
      isler: [],
    });
    expect(s!.durum).toBe("baslamadi");
    expect(s!.asama).toBeNull();
  });
});

describe("grafikDerle", () => {
  it("yalnız haritası olan projeler; seri bugün değerinde biter", () => {
    const g = gatherChart(
      [
        { slug: "robot-projesi", name: "Sample Robotics", accentColor: "blue" },
        { slug: "cad-projesi", name: "CAD Project", accentColor: "green" },
      ],
      [map("robot-projesi", [true, true, false, false])],
      new Date(NOW),
    );
    expect(g.seriler.map((s) => s.slug)).toEqual(["robot-projesi"]);
    expect(g.seriler[0]!.degerler.at(-1)).toBe(0.5);
    expect(g.seriler[0]!.degerler[0]).toBe(0);
  });
});

describe("cizelgeDerle", () => {
  it("teslim edilen iş verildiği andan teslimine, soru bekleyen iş son güncellemeden sonra 'bekledi'", () => {
    const day = new Date(NOW);
    day.setHours(0, 0, 0, 0);
    const g0 = day.getTime();
    const c = gatherTimeline(
      [
        is({ no: 1, role: "calisan1", givenAt: g0 + 9 * HOURS, deliveredAt: g0 + 11 * HOURS }),
        is({
          no: 2,
          role: "calisan2",
          status: "bekliyor",
          givenAt: g0 + 10 * HOURS,
          updatedAt: g0 + 12 * HOURS,
        }),
        is({ no: 3, role: "calisan3", givenAt: g0 - 30 * HOURS, deliveredAt: g0 - 20 * HOURS }),
        is({ no: 4, role: "calisan4", givenAt: g0 - 3 * HOURS, deliveredAt: g0 + 2 * HOURS }),
      ],
      Math.max(NOW, g0 + 13 * HOURS),
    );
    const line = (role: string) => c.satirlar.find((s) => s.rol === role)!.araliklar;
    expect(line("calisan1")).toEqual([
      { bas: g0 + 9 * HOURS, bit: g0 + 11 * HOURS, tur: "calisti" },
    ]);
    expect(line("calisan2").map((a) => a.tur)).toEqual(["calisti", "bekledi"]);
    expect(line("calisan3")).toEqual([]);
    // Gece yarısını aşan iş 00'da kesilir; eksen de 00'da başlar (sol kenar).
    expect(line("calisan4")).toEqual([{ bas: g0, bit: g0 + 2 * HOURS, tur: "calisti" }]);
    expect(c.bas).toBe(g0);
    expect(c.satirlar).toHaveLength(6);
    // Eksen en az 10 saat, şimdiyi kapsar ve 3 ya da 4 saatlik işaretlere oturur.
    expect(c.bit).toBeGreaterThanOrEqual(Math.max(NOW, g0 + 13 * HOURS));
    const hour = (c.bit - c.bas) / HOURS;
    expect(hour).toBeGreaterThanOrEqual(10);
    expect(hour % 3 === 0 || hour % 4 === 0).toBe(true);
  });
});
