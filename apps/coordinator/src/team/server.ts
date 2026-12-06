// Terminal akışı: ws://127.0.0.1:<WEB_PORT+1>/terminal/<rol>; koordinatör sohbeti: /sohbet[?proje=<slug>]
// (proje başına ayrı koordinatör oturumu; ses de /ses[?proje=<slug>]).
// Yalnızca Workspace arayüzünün kökeninden gelen bağlantılar kabul edilir (başka bir sitenin
// tarayıcıdan terminale ya da koordinatöre yazmasını önler).
import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import {
  VOICE_WS_PATH,
  isDictationRequest,
  isOnboardingRequest,
  CHAT_WS_PATH,
  isChatMode,
  withProjectPathResolve,
  remoteAccess,
  type ChatAttachment,
  type ChatClientMessage,
} from "@workspace/shared";
import type { Logger } from "../logger";
import { voiceConnection, type VoiceCreditCache } from "../voice/connection";
import { dictationConnection } from "../voice/dictation";
import { onboardingConnection } from "../onboarding/interview";
import type { EarlyResponder } from "../voice/early-reply";
import type { CoordinatorSession } from "./coordinator-session";
import type { CoordinatorManager } from "./coordinator-manager";
import { permittedAccounts, tailnetInfo } from "./tailnet";
import { terminalRoleFromUrl } from "./terminal-server";

export function allowedOrigin(
  origin: string | undefined,
  webPort: number,
  tailnetHost?: string | null,
): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (
      u.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(u.hostname) &&
      u.port === String(webPort)
    ) {
      return true;
    }
    // Tailnet üzerinden HTTPS (tailscale serve): yalnızca bu bilgisayarın tailnet adı, varsayılan port.
    return !!tailnetHost && u.protocol === "https:" && u.host === tailnetHost;
  } catch {
    return false;
  }
}

export { parseClientMessage, terminalRoleFromUrl } from "./terminal-server";

const TEXT_MAX = 100_000;
const EXTRA_MAX = 20;

function isExtra(v: unknown): v is ChatAttachment {
  const e = v as Partial<ChatAttachment> | null;
  return (
    typeof e === "object" &&
    e !== null &&
    typeof e.name === "string" &&
    typeof e.path === "string" &&
    typeof e.size === "number" &&
    typeof e.mime === "string"
  );
}

export function parseChatMessage(raw: string): ChatClientMessage | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m.t === "gonder" && typeof m.text === "string" && m.text.length <= TEXT_MAX) {
      const additions = Array.isArray(m.attachments) ? m.attachments.filter(isExtra).slice(0, EXTRA_MAX) : [];
      return { t: "gonder", text: m.text, ...(additions.length ? { attachments: additions } : {}) };
    }
    if (m.t === "izin_cevap" && typeof m.id === "string" && typeof m.permission === "boolean") {
      return { t: "izin_cevap", id: m.id, permission: m.permission };
    }
    if (m.t === "soru_cevap" && typeof m.id === "string") {
      if (m.answers === null) return { t: "soru_cevap", id: m.id, answers: null };
      if (typeof m.answers === "object" && !Array.isArray(m.answers)) {
        const answers: Record<string, string> = {};
        for (const [k, v] of Object.entries(m.answers as Record<string, unknown>)) {
          if (typeof v === "string" && v.length <= TEXT_MAX) answers[k] = v;
        }
        return { t: "soru_cevap", id: m.id, answers: answers };
      }
    }
    if (m.t === "durdur") return { t: "durdur" };
    if (m.t === "eski" && typeof m.before === "string" && m.before.length <= 200)
      return { t: "eski", before: m.before };
    if (m.t === "yeni_oturum") return { t: "yeni_oturum" };
    if (m.t === "ayar") {
      const model = typeof m.model === "string" && m.model.length <= 200 ? m.model : undefined;
      const mode = isChatMode(m.mode) ? m.mode : undefined;
      if (model === undefined && mode === undefined) return null;
      return { t: "ayar", ...(model !== undefined ? { model } : {}), ...(mode ? { mode: mode } : {}) };
    }
    if (m.t === "dosya_ara" && typeof m.requestId === "number" && typeof m.query === "string")
      return { t: "dosya_ara", requestId: m.requestId, query: m.query.slice(0, 200) };
    if (m.t === "duzenle" && typeof m.id === "string" && m.id.length <= 200) {
      if (m.text === undefined) return { t: "duzenle", id: m.id };
      if (typeof m.text === "string" && m.text.length <= TEXT_MAX)
        return { t: "duzenle", id: m.id, text: m.text };
    }
  } catch {
    // geçersiz ileti yok sayılır
  }
  return null;
}

function chatConnection(
  ws: WebSocket,
  coordinator: CoordinatorSession,
  newSession?: () => void,
): void {
  const send = (m: unknown) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };
  send(coordinator.gecmis());
  const unsubscribe = coordinator.subscribe(send);
  ws.on("message", (data) => {
    const m = parseChatMessage(String(data));
    if (!m) return;
    if (m.t === "gonder") coordinator.gonder(m.text, m.attachments);
    else if (m.t === "izin_cevap") coordinator.permissionAnswer(m.id, m.permission);
    else if (m.t === "soru_cevap") coordinator.questionAnswer(m.id, m.answers);
    else if (m.t === "yeni_oturum") newSession?.();
    else if (m.t === "eski") send(coordinator.eski(m.before));
    else if (m.t === "ayar")
      void coordinator.adjust(m).then((warning) => warning && send({ t: "uyari", text: warning }));
    else if (m.t === "dosya_ara") {
      const { requestId: identity } = m;
      void coordinator
        .fileSearch(m.query)
        .then((files) => send({ t: "dosyalar", requestId: identity, files }));
    } else if (m.t === "duzenle")
      void coordinator
        .duzenle(m.id, m.text)
        .then((warning) => warning && send({ t: "uyari", text: warning }));
    else void coordinator.stopTurn();
  });
  ws.on("close", unsubscribe);
}

/** Terminal penceresini (ws) role bağlar: yerel terminaller ya da terminal sunucusu; rol yoksa false. */
export type BindTerminal = (id: string, ws: WebSocket) => boolean;

export function startTerminalServer(
  bindTerminal: BindTerminal,
  opts: {
    port: number;
    webPort: number;
    log: Logger;
    coordinator?: Pick<CoordinatorManager, "session"> &
      Partial<Pick<CoordinatorManager, "refreshManual">>;
    voiceCredit?: VoiceCreditCache;
    voicePreReply?: EarlyResponder;
    voiceCache?: string;
    /** Sesli mod tanı kayıtları klasörü. */
    voiceDiagnoseFolder?: string;
  },
): WebSocketServer {
  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: opts.port,
    verifyClient: ({ origin, req }: { origin: string; req: IncomingMessage }) => {
      const tailnet = tailnetInfo();
      if (!allowedOrigin(origin, opts.webPort, tailnet?.host)) return false;
      const title = (name: string) => {
        const v = req.headers[name];
        return Array.isArray(v) ? v[0] : v;
      };
      const decision = remoteAccess({
        host: title("host"),
        origin,
        login: title("tailscale-user-login"),
        tailnet,
        izinli: permittedAccounts(),
      });
      if (decision === "red")
        opts.log.warn(
          { origin, login: title("tailscale-user-login") },
          "remote connection rejected",
        );
      return decision !== "red";
    },
  });
  wss.on("connection", (ws: WebSocket, req) => {
    const { path: path, project: project } = withProjectPathResolve(req.url);
    // Dikte (/ses?kip=dikte): yalnız yazıya çevirme; koordinatör oturumuna bağlanmaz.
    if (isDictationRequest(req.url)) {
      dictationConnection(ws, { log: opts.log });
      return;
    }
    // Karşılama akışı sohbeti (/sohbet?kip=onboarding): tek seferlik model çağrısı, oturuma bağlanmaz.
    if (isOnboardingRequest(req.url)) {
      onboardingConnection(ws, { log: opts.log });
      return;
    }
    if (path === VOICE_WS_PATH) {
      if (opts.coordinator && opts.voiceCredit) {
        voiceConnection(ws, opts.coordinator.session(project), {
          log: opts.log,
          kredi: opts.voiceCredit,
          ...(opts.voicePreReply ? { earlyReply: opts.voicePreReply } : {}),
          ...(opts.voiceCache ? { cache: opts.voiceCache } : {}),
          ...(opts.voiceDiagnoseFolder ? { diagnoseFolder: opts.voiceDiagnoseFolder } : {}),
        });
      } else ws.close(4404, "no such voice session");
      return;
    }
    if (path === CHAT_WS_PATH) {
      if (opts.coordinator) {
        const k = opts.coordinator;
        const o = k.session(project);
        chatConnection(ws, o, k.refreshManual && (() => void k.refreshManual!(o)));
      } else ws.close(4404, "no such chat");
      return;
    }
    const id = terminalRoleFromUrl(req.url);
    if (!id || !bindTerminal(id, ws)) ws.close(4404, "no such role");
  });
  wss.on("listening", () => opts.log.info({ port: opts.port }, "terminal server listening"));
  wss.on("error", (error) => opts.log.error({ err: error }, "terminal server error"));
  return wss;
}
