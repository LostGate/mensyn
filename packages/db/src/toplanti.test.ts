import { describe, expect, it } from "vitest";
import type { TeamActivity } from "./queue";
import {
  pendingGather,
  permissionTitle,
  projectSlug,
  questionSummary,
  type BuildInput,
  type MeetingProject,
} from "./toplanti";

const projects: MeetingProject[] = [
  { slug: "workspace", name: "Workspace", color: "purple", repoPath: "C:\\Workspace\\sistem" },
  {
    slug: "robot-projesi",
    name: "Kol Projesi",
    color: "blue",
    repoPath: "C:\\Workspace\\projeler\\robot-projesi",
  },
];

const input = (p: Partial<BuildInput>): BuildInput => ({
  ekip: null,
  koordinatorSorulari: [],
  kartlar: [],
  projeler: projects,
  ...p,
});

describe("proje etiketi", () => {
  it("slug, ad ve depo klasörü eşlenir; bilinmeyen null", () => {
    expect(projectSlug("Workspace", projects)).toBe("workspace");
    expect(projectSlug("sistem", projects)).toBe("workspace");
    expect(projectSlug("kol projesi", projects)).toBe("robot-projesi");
    expect(projectSlug("yok", projects)).toBeNull();
    expect(projectSlug(undefined, projects)).toBeNull();
  });
});

describe("tek satırlar", () => {
  it("düz metin sorudan soru işaretli son satır", () => {
    expect(
      questionSummary("İş bitti.\n\n**Commit'leyeyim mi?** Yoksa bekleyeyim mi?\nNot: dal hazır."),
    ).toBe("Commit'leyeyim mi? Yoksa bekleyeyim mi?");
    expect(questionSummary("Onay verirseniz birleştiririm.")).toBe(
      "Onay verirseniz birleştiririm.",
    );
  });

  it("izin başlığı Türkçe", () => {
    expect(permissionTitle("Bash command")).toBe("Komut");
    expect(permissionTitle("Edit file")).toBe("Dosya düzenleme");
    expect(permissionTitle("Bilinmeyen")).toBe("Bilinmeyen");
  });
});

describe("bekleyenleri derleme", () => {
  const team: TeamActivity = {
    updated: "2026-10-30T10:00:00Z",
    members: {
      koordinator: {
        open: true,
        running: true,
        lastOutput: null,
        action: { kind: "onay", time: "x" },
      },
      calisan1: {
        open: true,
        running: false,
        lastOutput: null,
        task: { title: "Site", project: "Workspace", time: "2026-10-30T09:00:00Z" },
        action: {
          kind: "onay",
          time: "2026-10-30T09:50:00Z",
          pending: {
            kind: "izin",
            title: "Bash command",
            body: ["npm run deploy"],
            question: "Do you want to proceed?",
            options: [
              { no: 1, text: "Yes" },
              { no: 2, text: "No" },
            ],
          },
        },
      },
      calisan2: {
        open: true,
        running: false,
        lastOutput: null,
        action: {
          kind: "cevap",
          time: "2026-10-30T09:40:00Z",
          pending: {
            kind: "anket",
            questions: [{ question: "Hangi renk?", title: "Renk", options: [], multi: false }],
          },
        },
      },
      calisan3: {
        open: true,
        running: false,
        lastOutput: null,
        task: { title: "Kol", project: "robot-projesi", time: "2026-10-30T08:00:00Z" },
        action: { kind: "cevap", time: "2026-10-30T09:45:00Z" },
      },
      // Kapalı terminal ve çalışan üye bekleyen sayılmaz.
      calisan4: {
        open: false,
        running: false,
        lastOutput: null,
        action: { kind: "cevap", time: "z" },
      },
      calisan5: {
        open: true,
        running: true,
        lastOutput: null,
        action: { kind: "yaziyor", time: "z" },
      },
    },
    coordinatorPermissions: [
      {
        id: "i1",
        project: "robot-projesi",
        tool: "Bash",
        summary: "git push",
        time: "2026-10-30T09:30:00Z",
      },
    ],
  };

  it("her kaynak doğru türde, en eski önce", () => {
    const list = pendingGather(
      input({
        ekip: team,
        koordinatorSorulari: [
          {
            project: "workspace",
            oge: {
              id: "s1",
              at: "2026-10-30T09:20:00Z",
              kind: "soru",
              text: "Hangi düzen?",
              questions: [{ question: "Hangi düzen?", title: "", options: [], multi: false }],
              status: "bekliyor",
            },
          },
          {
            project: null,
            oge: {
              id: "s2",
              at: "2026-10-30T09:21:00Z",
              kind: "soru",
              text: "Eski",
              questions: [],
              status: "cevaplandi",
            },
          },
        ],
        kartlar: [
          {
            id: "k1",
            no: 112,
            title: "Toplantı sayfası",
            project: "sistem",
            status: "bekliyor",
            action: "birlestir",
            risk: 1,
            role: "calisan6",
            createdAt: "2026-10-30T09:10:00Z",
            summary: "Tek sayfa",
          },
          {
            id: "k2",
            no: 111,
            title: "Eski",
            project: "sistem",
            status: "onaylandi",
            action: "birlestir",
            risk: 1,
            role: null,
            createdAt: "2026-10-30T08:00:00Z",
            summary: "",
          },
        ],
      }),
    );
    expect(list.map((b) => [b.kind, b.project, b.sender.name])).toEqual([
      ["onay-karti", "workspace", "Mochi"],
      ["koordinator-anket", "workspace", "Koordinatör"],
      ["koordinator-izin", "robot-projesi", "Koordinatör"],
      ["anket", null, "Byte"],
      ["soru", "robot-projesi", "Nova"],
      ["izin", "workspace", "Pixel"],
    ]);
    const permission = list.at(-1)!;
    expect(permission.summary).toBe("Komut: npm run deploy");
    expect(permission.anahtar).toBe("izin:calisan1:2026-10-30T09:50:00Z");
    // Ayrıntısız düz metin soru da listede (terminale git yolu açık).
    expect(list[4]!.summary).toBe("Cevabınızı bekliyor");
  });

  it("boş girdide boş liste", () => {
    expect(pendingGather(input({}))).toEqual([]);
  });

  // 2026-12-03: Luna'nın terminalinde araç çıktısı olarak görünen iç içe Claude Code ekranı izin
  // istemi sanıldı; başlık ve komut açılış afişinden ayrıştırıldı, bildirim ham afiş metniyle gitti.
  const singleMember = (
    action: NonNullable<NonNullable<TeamActivity["members"][string]>["action"]>,
  ): TeamActivity => ({
    updated: "2026-12-03T01:34:30Z",
    members: { calisan4: { open: true, running: false, lastOutput: null, action: action } },
  });
  const permissionAction = (title: string, body: string[]) => ({
    kind: "onay" as const,
    time: "2026-12-03T01:34:30Z",
    pending: {
      kind: "izin" as const,
      title: title,
      body: body,
      question: "",
      options: [{ no: 1, text: "Yes" }],
    },
  });

  it("açılış afişinden ayrıştırılan izin istemi bekleyen sayılmaz", () => {
    const team = singleMember(
      permissionAction("⎿  ▐▛███▜▌   Claude Code v2.1.334", [
        "▝▜█████▛▘  Opus 5.5 with high effort · Claude Max",
      ]),
    );
    expect(pendingGather(input({ ekip: team }))).toEqual([]);
  });

  it("izin özetine terminal süsü girmez; temiz metin kalmazsa yedek metin", () => {
    const clean = pendingGather(
      input({
        ekip: singleMember(permissionAction("Bash command", ["\x1b[1mnpm install\x1b[0m"])),
      }),
    );
    expect(clean[0]!.summary).toBe("Komut: npm install");
    const decorative = pendingGather(
      input({ ekip: singleMember(permissionAction("──────────", ["▐▛███▜▌"])) }),
    );
    expect(decorative[0]!.summary).toBe("İzin onayı bekliyor");
  });

  it("düz metin sorunun özeti afiş satırından alınmaz", () => {
    const list = pendingGather(
      input({
        ekip: singleMember({
          kind: "cevap",
          time: "2026-12-03T01:34:30Z",
          pending: {
            kind: "soru",
            text: "Kapak için koyu mu açık mı?\n▝▜█████▛▘  Opus 5.5 with high effort · Claude Max",
          },
        }),
      }),
    );
    expect(list[0]!.summary).toBe("Kapak için koyu mu açık mı?");
  });
});
