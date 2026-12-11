import { describe, expect, it } from "vitest";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonlQueue, sessionSummary } from "./activity";
import { TITLE_MAX, TaskTitles, taskText, haikuTitle, ruleTitle, systemNudge } from "./task-title";
import { continueMessage } from "../update-resume";

const cross = (body: string, name = "koordinator") =>
  `<cross-session-message from="uds:\\\\.\\pipe\\x" from-name="${name}" from-mode="prompting">\n${body}\n</cross-session-message>`;

const TASK =
  "[workspace] Ekip kartında yüz animasyonunun üstüne, çalışanın şu an hangi işe çalıştığını gösteren kısa bir başlık ekle. calisma ac sistem kart-is-basligi\nAli isteği: …";

describe("gorevMetni", () => {
  it("başka oturumdan gelen mesajın gövdesini ve proje etiketini alır", () => {
    const g = taskText(`<system-reminder>not</system-reminder>${cross(TASK)}`);
    expect(g?.proje).toBe("workspace");
    expect(g?.distinct).toBe(true);
    expect(g?.govde.startsWith("[workspace] Ekip kartında")).toBe(true);
  });

  it("proje koordinatöründen gelen etiketsiz mesajda projeyi gönderenden alır", () => {
    expect(taskText(cross("Envanteri bitir.", "koordinator-oyun-projesi"))?.proje).toBe(
      "oyun-projesi",
    );
  });

  it("sistem bildirimleri görev değildir; doğrudan istem görevdir", () => {
    expect(taskText("<task-notification><task-id>a</task-id></task-notification>")).toBeNull();
    // kapanış hazırlığı mesajı iş değildir (kartın başlığı "Bilgisayar kapanıyor" olmasın)
    expect(taskText("[kapanis] Bilgisayar kapanıyor. Elindekini bırak.")).toBeNull();
    expect(taskText(cross("[kapanis] Vazgeçildi, bilgisayar kapanmıyor."))).toBeNull();
    expect(taskText("Raporu PDF yap")).toMatchObject({
      govde: "Raporu PDF yap",
      distinct: false,
    });
  });

  it("sistemin terminale yazdığı devam dürtüsü iş değildir; koordinatörün [devam]'ı iştir", () => {
    // Pixel (2026-12-11): kartta "The update is finished · devam" görünüyordu
    expect(taskText(continueMessage("koyun-coin"))).toBeNull();
    expect(taskText(continueMessage(null))).toBeNull();
    expect(taskText("[System] The usage limit has reset; continue where you left off.")).toBeNull();
    expect(taskText("[Workspace] [devam] Oturumun yenilendi. Devir notunu oku.")).toBeNull();
    expect(taskText(cross("[koyun-coin] [devam] Değnek için nudge ekle."))?.proje).toBe(
      "koyun-coin",
    );
    expect(systemNudge("Metinde [devam] geçiyor")).toBe(false);
  });
});

describe("kuralBasligi", () => {
  it("etiketsiz ilk cümleden kısa başlık çıkarır", () => {
    const b = ruleTitle(TASK);
    expect(b.startsWith("Ekip kartında yüz animasyonunun üstüne")).toBe(true);
    expect(b.length).toBeLessThanOrEqual(TITLE_MAX + 1);
  });

  it("kısa cümleyi olduğu gibi bırakır", () => {
    expect(ruleTitle("[x] temiz kurulum paketi hazırla.")).toBe("Temiz kurulum paketi hazırla");
  });
});

describe("haikuBasligi", () => {
  it("temizler, YOK'u null, uzun metni undefined yapar", () => {
    expect(haikuTitle(' "Kart iş başlığı." \n')).toBe("Kart iş başlığı");
    expect(haikuTitle("YOK")).toBeNull();
    expect(haikuTitle("İş başlığı:\n\nTerminal kapanma analizi\n\nOlası nedenler: …")).toBe(
      "Terminal kapanma analizi",
    );
    expect(haikuTitle("bu bir başlık değil çünkü çok fazla kelime içeriyor gerçekten")).toBe(
      undefined,
    );
  });
});

describe("IsBasliklari", () => {
  it("kural başlığını hemen, Haiku başlığını sonra koyar; yeni iş olmayan mesaj önceki işi korur", async () => {
    const answer: Record<string, string | null> = { "Devam et.": null };
    const tasks = new TaskTitles(async (g) => (g in answer ? answer[g]! : "Kart iş başlığı"));
    tasks.see("calisan1", { text: cross(TASK), time: "2026-10-19T10:00:00Z" });
    expect(tasks.is("calisan1")?.title.startsWith("Ekip kartında")).toBe(true);
    await tasks.bekle();
    expect(tasks.is("calisan1")).toEqual({
      title: "Kart iş başlığı",
      project: "workspace",
      time: "2026-10-19T10:00:00Z",
    });
    tasks.see("calisan1", { text: cross("Devam et."), time: "2026-10-19T10:05:00Z" });
    await tasks.bekle();
    expect(tasks.is("calisan1")?.title).toBe("Kart iş başlığı");
  });

  it("belirgin görevde Haiku YOK derse kural başlığı kalır, önceki işe dönmez", async () => {
    const questions: (boolean | undefined)[] = [];
    const tasks = new TaskTitles(async (g, distinct) => {
      questions.push(distinct);
      return g.startsWith("[workspace] [devam]") ? null : "Kart iş başlığı";
    });
    tasks.see("calisan4", { text: cross(TASK), time: "2026-10-19T10:00:00Z" });
    await tasks.bekle();
    tasks.see("calisan4", {
      text: cross("[workspace] [devam] Elindeki iş bitince incele: terminaller kapandı."),
      time: "2026-10-19T11:00:00Z",
    });
    await tasks.bekle();
    expect(questions).toEqual([true, true]);
    expect(tasks.is("calisan4")).toEqual({
      title: "Elindeki iş bitince incele: terminaller kapandı",
      project: "workspace",
      time: "2026-10-19T11:00:00Z",
    });
  });

  it("sorgu yoksa yalnız belirgin görevde kural başlığı", () => {
    const tasks = new TaskTitles(null);
    tasks.see("a", { text: cross("tamam"), time: "2026-10-19T10:00:00Z" });
    expect(tasks.is("a")).toBeUndefined();
  });
});

describe("oturumOzeti.sonIstem", () => {
  it("son kullanıcı istemini tutar, araç sonucunu saymaz", () => {
    const lines = [
      { type: "user", timestamp: "2026-10-19T10:00:00Z", message: { content: cross(TASK) } },
      {
        type: "user",
        timestamp: "2026-10-19T10:00:05Z",
        message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] },
      },
    ].map((s) => JSON.stringify(s));
    expect(sessionSummary(lines).sonIstem?.time).toBe("2026-10-19T10:00:00Z");
  });

  // Claude Code başka oturumdan gelen mesajı isMeta ile, tur sürerken geleni kuyruk eki olarak yazar.
  it("isMeta ekip mesajını ve tur içinde gelen kuyruk ekini istem sayar", () => {
    const first = {
      type: "user",
      isMeta: true,
      timestamp: "2026-10-19T10:00:00Z",
      message: { content: cross(TASK) },
    };
    expect(sessionSummary([JSON.stringify(first)]).sonIstem?.time).toBe("2026-10-19T10:00:00Z");
    const extra = {
      type: "attachment",
      timestamp: "2026-10-19T10:01:00Z",
      attachment: { type: "queued_command", prompt: cross("[workspace] [devam] Ek bulgu") },
    };
    const summary = sessionSummary([first, extra].map((s) => JSON.stringify(s)));
    expect(summary.sonIstem?.time).toBe("2026-10-19T10:01:00Z");
  });

  it("ekip mesajı olmayan isMeta kaydı istem değildir", () => {
    const meta = {
      type: "user",
      isMeta: true,
      timestamp: "2026-10-19T10:00:00Z",
      message: { content: "hatırlatma" },
    };
    expect(sessionSummary([JSON.stringify(meta)]).sonIstem).toBeUndefined();
  });
});

describe("JsonlKuyrugu + IsBasliklari", () => {
  // Uzun turda görev mesajı dosyanın başında kalır; koordinatör yeniden açılınca kuyruk penceresi onu görmez.
  it("kuyruk penceresinin dışındaki görevden başlık çıkarır", () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-baslik-"));
    try {
      const path = join(dir, "oturum.jsonl");
      const task = {
        type: "user",
        isMeta: true,
        timestamp: "2026-10-19T10:00:00Z",
        message: { content: cross(TASK) },
      };
      const result = (i: number) => ({
        type: "user",
        timestamp: "2026-10-19T10:00:05Z",
        message: {
          content: [{ type: "tool_result", tool_use_id: `t${i}`, content: "x".repeat(500) }],
        },
      });
      const lines = [task, ...Array.from({ length: 50 }, (_, i) => result(i))];
      writeFileSync(path, lines.map((s) => JSON.stringify(s)).join("\n") + "\n");
      const queue = new JsonlQueue(4 * 1024);
      const summary = queue.oku(path);
      expect(summary?.sonIstem?.time).toBe("2026-10-19T10:00:00Z");
      const tasks = new TaskTitles(null);
      tasks.see("calisan4", summary?.sonIstem);
      expect(tasks.is("calisan4")).toMatchObject({ project: "workspace" });
      expect(tasks.is("calisan4")?.title).toMatch(/^Ekip kartında/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Pencere görevin ötesine kayınca dosya başından okunan eski görev (önceki iş) geri gelmemeli.
  it("pencere son görevin ötesine kayınca önceki görev geri gelmez", () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-baslik-"));
    try {
      const path = join(dir, "oturum.jsonl");
      const task = (time: string, body: string) => ({
        type: "user",
        isMeta: true,
        timestamp: time,
        message: { content: cross(body) },
      });
      const padding = Array.from({ length: 50 }, (_, i) => ({
        type: "user",
        timestamp: "2026-10-19T11:00:05Z",
        message: {
          content: [{ type: "tool_result", tool_use_id: `t${i}`, content: "x".repeat(500) }],
        },
      }));
      const write = (s: object[]) => s.map((x) => JSON.stringify(x)).join("\n") + "\n";
      const queue = new JsonlQueue(4 * 1024);
      writeFileSync(path, write([task("2026-10-19T10:00:00Z", "[workspace] Eski iş"), ...padding]));
      expect(queue.oku(path)?.sonIstem?.time).toBe("2026-10-19T10:00:00Z");
      appendFileSync(path, write([task("2026-10-19T11:00:00Z", "[workspace] Yeni iş")]));
      expect(queue.oku(path)?.sonIstem?.time).toBe("2026-10-19T11:00:00Z");
      appendFileSync(path, write(padding));
      expect(queue.oku(path)?.sonIstem?.time).toBe("2026-10-19T11:00:00Z");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("kuralBasligi etiketleri", () => {
  it("baştaki tüm etiketleri atar", () => {
    expect(ruleTitle("[workspace] [devam] Ek bulgu geldi")).toBe("Ek bulgu geldi");
  });
});
