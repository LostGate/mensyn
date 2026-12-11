// Koordinatör sürecinin içindeki yerel MCP ucu: `claude` CLI'ın `--mcp-config` ile bağlandığı,
// yalnız 127.0.0.1'i dinleyen HTTP sunucusu. Agent SDK'nın süreç içi MCP sunucusunun yerini alır.
// Her kayıt (bir çağrının araç seti) kendi rastgele anahtarıyla ayrı bir yol alır.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";

export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

/** Araç tanımı; Agent SDK'nın `tool()` çıktısıyla aynı biçim (geçiş boyunca ikisi de kabul edilir). */
export interface LocalTool {
  name: string;
  description: string;
  inputSchema: Record<string, z.ZodType>;
  annotations?: Record<string, unknown> | undefined;
  handler: (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    args: any,
    extra: unknown,
  ) => Promise<ToolResult | { content: unknown[]; isError?: boolean }>;
}

/** Araç tanımlar (imza SDK'nın `tool()` işleviyle aynı). */
export function defineTool<S extends Record<string, z.ZodType>>(
  name: string,
  description: string,
  inputSchema: S,
  handler: (args: z.infer<z.ZodObject<S>>, extra: unknown) => Promise<ToolResult>,
  extras?: { annotations?: Record<string, unknown> },
): LocalTool {
  return {
    name,
    description,
    inputSchema,
    handler,
    ...(extras?.annotations ? { annotations: extras.annotations } : {}),
  };
}

/** `--mcp-config` içindeki sunucu girdisi. */
export interface LocalMcpConfig {
  type: "http";
  url: string;
  headers: Record<string, string>;
}

export interface LocalMcpRegistration {
  config: LocalMcpConfig;
  /** Kaydı kapatır: anahtar geçersizleşir, süren çağrılar iptal edilir. */
  dispose: () => void;
}

interface Route {
  name: string;
  token: Buffer;
  tools: Map<string, LocalTool>;
  running: Set<AbortController>;
}

const MAX_BODY = 8 * 1024 * 1024;

/**
 * CLI arka ucunda araç sunucusunun adı. SDK'daki "workspace" adı kullanılamaz: `claude` bu adı
 * taşıyan `--mcp-config` girdisini hata vermeden yok sayar (2.1.325 ve 2.1.334'te ölçüldü).
 */
export const LOCAL_MCP_SERVER = "workspace-tools";

/** `claude`'un sessizce yok saydığı sunucu adları. */
const RESERVED_NAMES = new Set(["workspace"]);

function toolSchema(t: LocalTool): Record<string, unknown> {
  const schema = z.toJSONSchema(z.object(t.inputSchema), { target: "draft-7" }) as Record<
    string,
    unknown
  >;
  delete schema.$schema;
  return schema;
}

export class LocalMcpHost {
  private server: Server | null = null;
  private listening: Promise<number> | null = null;
  private readonly routes = new Map<string, Route>();

  private listen(): Promise<number> {
    this.listening ??= new Promise<number>((resolve, reject) => {
      const server = createServer((req, res) => void this.handle(req, res));
      // İzin kartı dakikalarca bekleyebilir: istek süresi sınırsız.
      server.requestTimeout = 0;
      server.on("error", reject);
      server.listen(0, "127.0.0.1", () => {
        // Açık MCP ucu süreci (ve testleri) ayakta tutmasın.
        server.unref();
        this.server = server;
        resolve((server.address() as AddressInfo).port);
      });
    });
    return this.listening;
  }

  /** Araç setini kaydeder; dönen yapılandırma `claude --mcp-config`e verilir. */
  async register(name: string, tools: LocalTool[]): Promise<LocalMcpRegistration> {
    if (RESERVED_NAMES.has(name)) {
      throw new Error(`MCP server name "${name}" is ignored by Claude Code; use LOCAL_MCP_SERVER`);
    }
    const port = await this.listen();
    const id = randomBytes(12).toString("hex");
    const token = randomBytes(24).toString("hex");
    const route: Route = {
      name,
      token: Buffer.from(token),
      tools: new Map(tools.map((t) => [t.name, t])),
      running: new Set(),
    };
    this.routes.set(id, route);
    return {
      config: {
        type: "http",
        url: `http://127.0.0.1:${port}/mcp/${id}`,
        headers: { Authorization: `Bearer ${token}` },
      },
      dispose: () => {
        this.routes.delete(id);
        for (const c of route.running) c.abort();
        route.running.clear();
      },
    };
  }

  /** Sunucuyu kapatır (süreç kapanışı ve testler). */
  async close(): Promise<void> {
    for (const r of this.routes.values()) for (const c of r.running) c.abort();
    this.routes.clear();
    const server = this.server;
    this.server = null;
    this.listening = null;
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    }
  }

  private route(req: IncomingMessage): Route | null {
    const id = /^\/mcp\/([0-9a-f]+)$/.exec((req.url ?? "").split("?")[0] ?? "")?.[1];
    const route = id ? this.routes.get(id) : undefined;
    if (!route) return null;
    const given = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
    if (given.length !== route.token.length || !timingSafeEqual(given, route.token)) return null;
    return route;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const route = this.route(req);
    if (!route) {
      res.writeHead(404).end();
      return;
    }
    if (req.method === "DELETE") {
      res.writeHead(200).end();
      return;
    }
    if (req.method !== "POST") {
      // Sunucudan istemciye akış (GET) sunulmuyor.
      res.writeHead(405, { allow: "POST, DELETE" }).end();
      return;
    }
    let body = "";
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY) {
        res.writeHead(413).end();
        return;
      }
      body += chunk;
    }
    let msg: { id?: unknown; method?: string; params?: Record<string, unknown> };
    try {
      msg = JSON.parse(body) as typeof msg;
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (msg.id === undefined || msg.id === null) {
      // Bildirim: cevap beklenmez.
      res.writeHead(202).end();
      return;
    }
    const send = (payload: Record<string, unknown>) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...payload }));
    };
    switch (msg.method) {
      case "initialize":
        send({
          result: {
            protocolVersion: (msg.params?.protocolVersion as string | undefined) ?? "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: { name: route.name, version: "1.0.0" },
          },
        });
        return;
      case "ping":
        send({ result: {} });
        return;
      case "tools/list":
        send({
          result: {
            tools: [...route.tools.values()].map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: toolSchema(t),
              ...(t.annotations ? { annotations: t.annotations } : {}),
            })),
          },
        });
        return;
      case "tools/call": {
        const name = msg.params?.name as string | undefined;
        const tool = name ? route.tools.get(name) : undefined;
        if (!tool) {
          send({ error: { code: -32602, message: `Unknown tool: ${name ?? ""}` } });
          return;
        }
        const parsed = z.object(tool.inputSchema).safeParse(msg.params?.arguments ?? {});
        if (!parsed.success) {
          const issues = parsed.error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; ");
          send({
            result: {
              content: [{ type: "text", text: `Invalid arguments: ${issues}` }],
              isError: true,
            },
          });
          return;
        }
        // İstemci bağlantıyı keserse (tur durduruldu) süren çağrı iptal edilir.
        const abort = new AbortController();
        route.running.add(abort);
        res.on("close", () => {
          if (!res.writableEnded) abort.abort();
        });
        try {
          const result = await tool.handler(parsed.data, { signal: abort.signal });
          send({ result });
        } catch (err) {
          send({
            result: {
              content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
              isError: true,
            },
          });
        } finally {
          route.running.delete(abort);
        }
        return;
      }
      default:
        send({ error: { code: -32601, message: `Method not found: ${msg.method ?? ""}` } });
    }
  }
}

/** Koordinatör sürecinin tek yerel MCP ucu. */
export const localMcp = new LocalMcpHost();

/** İzin sorularını cevaplayan aracın adı (`--permission-prompt-tool mcp__<sunucu>__approve`). */
export const APPROVE_TOOL = "approve";

export type GateDecision =
  | { behavior: "allow"; updatedInput?: Record<string, unknown> }
  | { behavior: "deny"; message: string };

export type LocalGate = (
  toolName: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<GateDecision>;

/** İzin köprüsü: CLI her izin sorusunda bu aracı çağırır; karar kapıdan (onay kartı) gelir. */
export function approveTool(gate: LocalGate): LocalTool {
  return defineTool(
    APPROVE_TOOL,
    "Permission prompt bridge. Called by Claude Code itself, not by the model.",
    {
      tool_name: z.string(),
      input: z.record(z.string(), z.unknown()).default({}),
      tool_use_id: z.string().optional(),
    },
    async (a, extra) => {
      const signal =
        (extra as { signal?: AbortSignal } | undefined)?.signal ?? new AbortController().signal;
      const d = await gate(a.tool_name, a.input, signal);
      const payload =
        d.behavior === "allow"
          ? { behavior: "allow", updatedInput: d.updatedInput ?? a.input }
          : { behavior: "deny", message: d.message };
      return { content: [{ type: "text", text: JSON.stringify(payload) }] };
    },
  );
}

/** İzin kartı saatlerce bekleyebilsin: varsayılan MCP araç süresi (~60 sn) bununla uzatılır. */
export const MCP_TOOL_TIMEOUT_MS = 24 * 60 * 60 * 1000;
