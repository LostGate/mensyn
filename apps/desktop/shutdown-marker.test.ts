import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import { WINDOWS_MARKER, writeShutdownMarker, watchShutdown } from "./shutdown-marker.cjs";
import { WINDOWS_MARKER as COORDINATOR_NAME } from "../coordinator/src/shutdown";

const root = mkdtempSync(join(tmpdir(), "ws-kapanis-isaret-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("Windows kapanış işareti", () => {
  it("koordinatörün okuduğu dosyaya yazar", () => {
    expect(WINDOWS_MARKER).toBe(COORDINATOR_NAME);
    const path = writeShutdownMarker(join(root, "workspace.db"), "session-end", 42);
    expect(path).toBe(join(root, "ekip", COORDINATOR_NAME));
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
      time: 42,
      reason: "session-end",
      zaman: 42,
      neden: "session-end",
    });
  });
  it("pencerenin session-end olayında yazar; yazılamazsa sessiz", () => {
    const window = new EventEmitter();
    const dbPath = join(root, "b", "workspace.db");
    watchShutdown({ window, powerMonitor: new EventEmitter(), dbPath });
    window.emit("session-end");
    const d = JSON.parse(readFileSync(join(root, "b", "ekip", WINDOWS_MARKER), "utf8"));
    expect(d.neden).toBe("session-end");
    expect(writeShutdownMarker("\0geçersiz/x.db", "x")).toBeNull();
  });
});
