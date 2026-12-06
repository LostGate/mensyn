import { afterEach, describe, expect, it } from "vitest";
import { configureClaudeBackend } from "../claude/backend";
import type { CliOptions } from "../claude/cli-process";
import {
  EarlyResponder,
  TUR_SINIRI,
  type CliOpener,
  EARLY_REPLY_SESSION_NAME,
  EARLY_REPLY_INSTRUCTION,
  OUTSIDE_WINDOW,
  earlyReplyRequest,
  clearEarlyReply,
} from "./early-reply";

describe("onCevapTemizle", () => {
  it("kısa karşılığı kabul eder, noktalamayı tamamlar", () => {
    expect(clearEarlyReply("Hemen bakıyorum.")).toBe("Hemen bakıyorum.");
    expect(clearEarlyReply(' "Tamam, anladım" ')).toBe("Tamam, anladım.");
  });
  it("uzun, sayılı ya da boş cevabı reddeder (bilgi uydurmasın)", () => {
    expect(clearEarlyReply("Kuyrukta şu an üç görev bekliyor ve biri sürüyor.")).toBeNull();
    expect(clearEarlyReply("3 görev var.")).toBeNull();
    expect(clearEarlyReply("   ")).toBeNull();
  });
});

describe("gerek yok", () => {
  it("Haiku YOK derse ön cevap çalınmaz", () => {
    expect(clearEarlyReply("YOK")).toBeNull();
    expect(clearEarlyReply("Yok.")).toBeNull();
  });
});

describe("oturum adı", () => {
  it("Haiku oturumu oturumlar arası listede açık adla görünür", () => {
    let option: { extraArgs?: Record<string, string | null> } | undefined;
    const fake = ((a: { options?: typeof option }) => {
      option = a.options;
      return {
        [Symbol.asyncIterator]: async function* () {},
        close() {},
        interrupt: async () => {},
      };
    }) as unknown as ConstructorParameters<typeof EarlyResponder>[1];
    const log = {
      info() {},
      warn() {},
      debug() {},
      error() {},
    } as unknown as ConstructorParameters<typeof EarlyResponder>[0];
    new EarlyResponder(log, fake).isit();
    expect(option?.extraArgs?.name).toBe(EARLY_REPLY_SESSION_NAME);
  });
});

describe("kurulu claude arka ucu", () => {
  const log = {
    info() {},
    warn() {},
    debug() {},
    error() {},
  } as unknown as ConstructorParameters<typeof EarlyResponder>[0];

  /** Her `send`e bir yanıt ve sonuç veren sahte süreç. */
  function fakeCli(reply: (text: string) => string = () => "Hemen bakıyorum") {
    const opened: { options: CliOptions; sent: string[]; closed: boolean }[] = [];
    const open: CliOpener = (options) => {
      const queue: { type: string; [key: string]: unknown }[] = [];
      let wake: (() => void) | null = null;
      const rec = { options, sent: [] as string[], closed: false };
      opened.push(rec);
      return {
        send(content: string) {
          rec.sent.push(content);
          queue.push(
            {
              type: "assistant",
              parent_tool_use_id: null,
              message: { content: [{ type: "text", text: reply(content) }] },
            },
            { type: "result", subtype: "success" },
          );
          wake?.();
        },
        close() {
          rec.closed = true;
          wake?.();
        },
        async *[Symbol.asyncIterator]() {
          for (;;) {
            const m = queue.shift();
            if (m) {
              yield m;
              continue;
            }
            if (rec.closed) return;
            await new Promise<void>((r) => (wake = r));
            wake = null;
          }
        },
      };
    };
    return { open, opened };
  }

  afterEach(() => configureClaudeBackend(null));

  it("bayrak cli iken hazır bekleyen süreç açılır: araçsız, ayarsız, düşünmesiz, adlı", async () => {
    configureClaudeBackend("cli");
    const { open, opened } = fakeCli();
    const responder = new EarlyResponder(log, undefined, open);
    responder.isit();
    expect(opened).toHaveLength(1);
    expect(opened[0]!.options).toMatchObject({
      systemPrompt: EARLY_REPLY_INSTRUCTION,
      thinkingOff: true,
      tools: [],
      settingSources: [],
      name: EARLY_REPLY_SESSION_NAME,
    });
    expect(opened[0]!.options.persistSession).toBeUndefined();
    expect(await responder.generate("şu dosyaya bak", "disi")).toBe("Hemen bakıyorum.");
    expect(await responder.generate("devam et")).toBe("Hemen bakıyorum.");
    // İki tur aynı süreçte gider.
    expect(opened).toHaveLength(1);
    expect(opened[0]!.sent).toEqual([`${OUTSIDE_WINDOW} şu dosyaya bak`, "devam et"]);
    responder.kapat();
    expect(opened[0]!.closed).toBe(true);
  });

  it("tur sınırı dolunca yeni süreç arka planda açılır, eskisi kapanır", async () => {
    configureClaudeBackend("cli");
    const { open, opened } = fakeCli();
    const responder = new EarlyResponder(log, undefined, open);
    for (let i = 0; i < TUR_SINIRI; i++) await responder.generate("bak");
    await new Promise((r) => setImmediate(r));
    expect(opened).toHaveLength(2);
    expect(opened[0]!.closed).toBe(true);
    expect(opened[1]!.sent).toEqual([]);
    expect(await responder.generate("bir daha")).toBe("Hemen bakıyorum.");
    expect(opened).toHaveLength(2);
    responder.kapat();
  });

  it("süreç açılamazsa ön cevap atlanır, hata fırlamaz", async () => {
    configureClaudeBackend("cli");
    const responder = new EarlyResponder(log, undefined, () => {
      throw new Error("claude not found");
    });
    expect(() => responder.isit()).not.toThrow();
    expect(await responder.generate("bak")).toBeNull();
  });

  it("bayrak sdk iken kurulu claude açılmaz", () => {
    configureClaudeBackend("sdk");
    const { open, opened } = fakeCli();
    const sdk = (() => ({
      [Symbol.asyncIterator]: async function* () {},
      close() {},
    })) as unknown as ConstructorParameters<typeof EarlyResponder>[1];
    new EarlyResponder(log, sdk, open).isit();
    expect(opened).toHaveLength(0);
  });
});

describe("takip penceresi", () => {
  it("pencere dışındaki söz işaretlenir; içindeki olduğu gibi gider", () => {
    expect(earlyReplyRequest("sıkıldın anladığım kadarıyla", "disi")).toBe(
      `${OUTSIDE_WINDOW} sıkıldın anladığım kadarıyla`,
    );
    expect(earlyReplyRequest("devam et", "pencere")).toBe("devam et");
  });

  it("talimat işaretli sözde emin değilse YOK demesini söyler", () => {
    expect(EARLY_REPLY_INSTRUCTION).toContain(`If the message starts with "${OUTSIDE_WINDOW}"`);
    expect(EARLY_REPLY_INSTRUCTION).toContain("if you are not sure, write only YOK");
  });
});
