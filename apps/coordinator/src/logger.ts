import { mkdirSync } from "node:fs";
import { join } from "node:path";
import pino from "pino";

/**
 * Günlük: her zaman LOG_DIR\<dosya> (JSON; varsayılan coordinator.log). Bir terminale bağlıyken ayrıca okunaklı
 * konsol çıktısı; gizli çalışırken (kararlı mod) konsola yazılmaz, dosya yeterli.
 */
export function createLogger(logDir: string, file = "coordinator.log") {
  mkdirSync(logDir, { recursive: true });
  const interactive = process.stdout.isTTY === true;
  return pino({
    level: process.env.LOG_LEVEL ?? "info",
    transport: {
      targets: [
        {
          target: "pino/file",
          level: "info",
          options: { destination: join(logDir, file), mkdir: true },
        },
        ...(interactive
          ? [
              {
                target: "pino-pretty",
                level: "debug",
                options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname" },
              },
            ]
          : []),
      ],
    },
  });
}

export type Logger = ReturnType<typeof createLogger>;
