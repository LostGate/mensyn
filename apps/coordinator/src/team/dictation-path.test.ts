// Dikte yolu uçtan uca: terminal sunucusu /ses?kip=dikte bağlantısını koordinatör oturumu olmadan da
// kabul eder ve dikte el sıkışmasını (hazir) gönderir.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { dictationPath } from "@workspace/shared";
import type { Logger } from "../logger";
import { startTerminalServer } from "./server";

const silent = { info() {}, warn() {}, error() {} } as unknown as Logger;
let close: (() => void) | null = null;
afterEach(() => close?.());

describe("dikte ws yolu", () => {
  it("/ses?kip=dikte bağlanır ve hazir iletisi gelir", async () => {
    const webPort = 4999;
    const wss = startTerminalServer(() => false, { port: 0, webPort, log: silent });
    close = () => wss.close();
    await new Promise((r) => wss.once("listening", r));
    const { port } = wss.address() as AddressInfo;
    const ws = new WebSocket(`ws://127.0.0.1:${port}${dictationPath()}`, {
      origin: `http://127.0.0.1:${webPort}`,
    });
    const first = await new Promise<unknown>((resolve, reject) => {
      ws.once("message", (d) => resolve(JSON.parse(String(d))));
      ws.once("error", reject);
    });
    ws.close();
    expect(first).toMatchObject({ t: "hazir" });
  });
});
