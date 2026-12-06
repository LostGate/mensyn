import { optionName, questionsExtract } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { answerText } from "../components/coordinator/question-card";
import { todosVisible } from "../components/coordinator/todos";
import { emptyState, chatReducer } from "./chat-state";

const z = "2026-10-22T10:00:00.000Z";

describe("soru kartı", () => {
  it("önerilen seçenek etiketten ayrılır (Türkçe ve İngilizce)", () => {
    expect(optionName("PETG (Önerilen)")).toEqual({ name: "PETG", recommended: true });
    expect(optionName("Blue (Recommended)")).toEqual({ name: "Blue", recommended: true });
    expect(optionName("PLA")).toEqual({ name: "PLA", recommended: false });
  });

  it("AskUserQuestion girdisi ayıklanır; bozuk madde atlanır", () => {
    expect(
      questionsExtract({
        questions: [
          {
            question: "Hangi?",
            header: "H",
            multiSelect: true,
            options: [{ label: "A", description: "a" }, { label: 3 }],
          },
          { question: 5 },
        ],
      }),
    ).toEqual([
      { question: "Hangi?", title: "H", multi: true, options: [{ label: "A", description: "a" }] },
    ]);
    expect(questionsExtract(null)).toEqual([]);
  });

  it("cevap: çoklu seçim virgülle, Diğer metni sona; kapalı Diğer sayılmaz", () => {
    expect(answerText({ etiketler: ["A", "B"], diger: " özel ", digerAcik: true })).toBe(
      "A, B, özel",
    );
    expect(answerText({ etiketler: [], diger: "yazı", digerAcik: false })).toBe("");
  });
});

describe("yapılacaklar", () => {
  it("liste geçmişle gelir, çerçeveyle güncellenir", () => {
    let s = chatReducer(emptyState, {
      t: "gecmis",
      items: [],
      permissions: [],
      running: false,
      todos: [{ id: "1", text: "A", status: "bekliyor" }],
    });
    expect(s.yapilacaklar).toHaveLength(1);
    s = chatReducer(s, { t: "yapilacaklar", list: [{ id: "1", text: "A", status: "bitti" }] });
    expect(s.yapilacaklar[0]!.status).toBe("bitti");
    // Eski sunucu listeyi göndermezse boş.
    expect(
      chatReducer(s, { t: "gecmis", items: [], permissions: [], running: false }).yapilacaklar,
    ).toEqual([]);
  });

  it("hepsi bitip koordinatör durunca liste gizlenir", () => {
    const done = [{ id: "1", text: "A", status: "bitti" as const }];
    expect(todosVisible(done, true)).toBe(true);
    expect(todosVisible(done, false)).toBe(false);
    expect(todosVisible([{ id: "1", text: "A", status: "bekliyor" }], false)).toBe(true);
    expect(todosVisible([], true)).toBe(false);
  });

  it("soru öğesi upsert ile güncellenir", () => {
    const question = {
      id: "q",
      at: z,
      kind: "soru" as const,
      text: "S?",
      questions: [],
      status: "bekliyor" as const,
    };
    let s = chatReducer(emptyState, { t: "mesaj", item: question });
    s = chatReducer(s, { t: "mesaj", item: { ...question, status: "cevaplandi" } });
    expect(s.ogeler).toHaveLength(1);
    expect(s.ogeler[0]).toMatchObject({ status: "cevaplandi" });
  });
});
