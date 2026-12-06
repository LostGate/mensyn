// Uçtan uca: sesli mod + gerçek KoordinatorOturumu (sahte SDK sorgusu). Ali araç sürerken
// araya girince süren tur kesilmemeli (interrupt yok), yeni söz aynı tura mid-turn girmeli;
// kesme yalnız açık "dur/iptal" sözüyle olur.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  Options,
  SDKMessage,
  SDKUserMessage,
  query as sdkQuery,
} from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { teamRoleList, type VoiceServerMessage } from "@workspace/shared";
import type { Logger } from "../logger";
import { CoordinatorSession } from "../team/coordinator-session";
import { VoiceSession } from "./voice-session";

const role = teamRoleList().find((r) => r.id === "koordinator")!;
const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeQuery() {
  const calls: {
    inputs: SDKUserMessage[];
    push: (m: unknown) => void;
    interrupt: ReturnType<typeof vi.fn>;
  }[] = [];
  const query = ((params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
    const queue: unknown[] = [];
    let wake: (() => void) | null = null;
    let done = false;
    const interrupt = vi.fn(async () => undefined);
    const call = {
      inputs: [] as SDKUserMessage[],
      push: (m: unknown) => {
        queue.push(m);
        wake?.();
      },
      interrupt,
    };
    calls.push(call);
    void (async () => {
      for await (const m of params.prompt) call.inputs.push(m);
    })();
    const gen = (async function* () {
      for (;;) {
        const m = queue.shift();
        if (m) {
          yield m as SDKMessage;
          continue;
        }
        if (done) return;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
    })();
    return Object.assign(gen, {
      interrupt,
      setMaxThinkingTokens: async () => undefined,
      applyFlagSettings: async () => undefined,
      close: () => {
        done = true;
        wake?.();
      },
    });
  }) as unknown as typeof sdkQuery;
  return { query, calls };
}

describe("sesli modda araya girme süren aracı kesmez", () => {
  let dir: string;
  let db: Db;
  let close: () => void;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-sesli-kesme-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  function setup() {
    const { query, calls } = fakeQuery();
    const coordinator = new CoordinatorSession({
      role,
      db,
      log,
      repo: {
        workspaceRoot: "C:/workspace",
        sessionOf: () => undefined,
        saveSession: () => {},
        writeRoleFiles: () => ({ prompt: join(dir, "p.md"), settings: join(dir, "a.json") }),
      },
      query,
      extraPath: () => null,
    });
    const words: string[] = [];
    const stt = {
      gonder: () => {},
      bitir: vi.fn(async () => words.shift() ?? ""),
      kapat: () => {},
    };
    const outgoing: VoiceServerMessage[] = [];
    const voice = new VoiceSession({
      beyin: coordinator,
      log,
      sendChunk: (m) => outgoing.push(m),
      sendVoice: () => {},
      soz: () => stt,
      // Uzun seslendirme: araya girme anında hâlâ konuşuyor.
      voice: (_m, part, signal) =>
        new Promise((resolve) => {
          part(Buffer.alloc(2));
          signal.addEventListener("abort", () => resolve(2));
        }),
      kredi: async () => null,
    });
    const say = async (text: string) => {
      words.push(text);
      await voice.client({ t: "basla" });
      await voice.client({ t: "bitti" });
      await tick();
    };
    return { koordinator: coordinator, ses: voice, calls, giden: outgoing, soyle: say };
  }

  it("araç sürerken gelen söz interrupt üretmez, aynı tura eklenir; 'dur' kesme üretir", async () => {
    const k = setup();
    await k.soyle("logoyu çalışana gönder");
    const call = k.calls[0]!;
    // Koordinatör konuşmaya başladı ve araç çağırdı (SendMessage sürüyor).
    call.push({
      type: "assistant",
      parent_tool_use_id: null,
      message: {
        id: "m1",
        role: "assistant",
        content: [
          { type: "text", text: "Logoyu gönderiyorum efendim. " },
          {
            type: "tool_use",
            id: "t1",
            name: "SendMessage",
            input: { to: "calisan1", message: "logo" },
          },
        ],
      },
    });
    await tick();
    await tick();
    expect(k.koordinator.calisiyor).toBe(true);

    // Ali araya girer: istemci çalan sesi keser ("kes"), ardından söz gelir.
    await k.ses.client({ t: "kes" });
    await k.soyle("bir de renkleri koyulaştırsın lütfen");

    expect(call.interrupt).not.toHaveBeenCalled();
    expect(k.koordinator.calisiyor).toBe(true);
    const contents = call.inputs.map((m) => m.message.content as string);
    expect(contents).toHaveLength(2);
    expect(contents[1]).toContain("bir de renkleri koyulaştırsın lütfen");

    // Yalnız açık durdurma komutu turu keser.
    await k.soyle("dur");
    expect(call.interrupt).toHaveBeenCalledOnce();
    expect(call.inputs).toHaveLength(2);
    k.ses.kapat();
    k.koordinator.stop();
  });
});
