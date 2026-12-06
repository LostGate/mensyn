// Koordinatörün sonuç kartı aracı (SDK içi MCP: mcp__workspace__sonuc_goster). İş bitince kısa
// açıklama + çıktının kendisi sohbete kart olarak düşer; kart oluşunca masaüstü bildirimi gider
// (web /api/canli "sonuc" olayı → Electron). Dosyalar Workspace kökünden, gizli dosyalar hariç (sonuc-dosya.ts).
import { basename } from "node:path";
import { statSync } from "node:fs";
import { createSdkMcpServer, tool, type McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { resultFileType, type ChatItem, type ResultItem } from "@workspace/shared";
import { resultFileResolve, resultRoots } from "@workspace/shared/sonuc-dosya";
import { address } from "@workspace/shared";
import { rememberLocalTools } from "../claude/cli-stream";

export const RESULT_TOOL = "mcp__workspace__sonuc_goster";

type ResultChatItem = Extract<ChatItem, { kind: "sonuc" }>;

const inputShape = {
  baslik: z
    .string()
    .min(1)
    .max(80)
    .describe("Short name of the task (also shown in the notification)."),
  aciklama: z.string().min(1).max(400).describe("What was done, in 1–2 plain sentences."),
  dosyalar: z
    .array(z.string())
    .max(12)
    .optional()
    .describe("Full paths of the output files (under the Workspace root; hidden files excluded)."),
  connections: z
    .array(z.object({ url: z.string().max(2000), etiket: z.string().max(80).optional() }))
    .max(6)
    .optional()
    .describe("Site or preview URLs."),
  kod: z
    .object({
      dal: z.string().min(1).max(120),
      depo: z.string().max(80).optional(),
      dosyalar: z.array(z.string().max(300)).max(60).default([]),
    })
    .optional()
    .describe("Branch name and changed files for a code task."),
};

export type ResultInput = {
  baslik: string;
  aciklama: string;
  dosyalar?: string[] | undefined;
  connections?: { url: string; etiket?: string | undefined }[] | undefined;
  kod?: { dal: string; depo?: string | undefined; dosyalar?: string[] | undefined } | undefined;
};

/** Girdiden kart öğesi; reddedilen dosya ya da bağlantı varsa hata (kart açılmaz, model düzeltir). */
export function setupResultItem(
  g: ResultInput,
  workspaceRoot: string,
  identity: { id: string; zaman: string },
): { oge: ResultChatItem } | { hata: string } {
  const items: ResultItem[] = [];
  const reject: string[] = [];
  for (const path of g.dosyalar ?? []) {
    const real = resultFileResolve(path, workspaceRoot);
    if (!real) {
      reject.push(path);
      continue;
    }
    const name = basename(real);
    items.push({
      kind: "dosya",
      path: real,
      name: name,
      size: statSync(real).size,
      fileType: resultFileType(name),
    });
  }
  for (const b of g.connections ?? []) {
    let url: URL | null = null;
    try {
      url = new URL(b.url);
    } catch {
      url = null;
    }
    if (!url || !/^https?:$/.test(url.protocol)) {
      reject.push(b.url);
      continue;
    }
    items.push({ kind: "baglanti", url: url.href, label: b.etiket?.trim() || url.host });
  }
  if (g.kod) {
    items.push({
      kind: "kod",
      branch: g.kod.dal.trim(),
      ...(g.kod.depo ? { repo: g.kod.depo.trim() } : {}),
      files: (g.kod.dosyalar ?? []).map((d) => d.trim()).filter(Boolean),
    });
  }
  if (reject.length) {
    return {
      hata:
        `These could not be shown (file missing, outside the allowed roots, or not http/https): ${reject.join(", ")}. ` +
        `Allowed roots: ${resultRoots(workspaceRoot).join(" · ")}. Fix and call again.`,
    };
  }
  return {
    oge: {
      id: identity.id,
      at: identity.zaman,
      kind: "sonuc",
      title: g.baslik.trim(),
      text: g.aciklama.trim(),
      items: items,
    },
  };
}

export function resultServer(o: {
  workspaceRoot: string;
  goster: (item: ResultChatItem) => void;
  kimlik: () => { id: string; zaman: string };
}): McpServerConfig {
  const tools = [
    tool(
      "sonuc_goster",
      "When a task is done (a worker delivered, or your own work finished), shows the result as a card in " +
        address() +
        "'s " +
        "chat and sends a desktop notification. The card holds a 1–2 sentence description and " +
        "the output itself: files (image, video, PDF, document; full path), preview/site " +
        "link, branch and changed files for a code task. For finished work only, not interim status.",
      inputShape,
      async (g) => {
        const r = setupResultItem(g, o.workspaceRoot, o.kimlik());
        if ("hata" in r) return { content: [{ type: "text", text: r.hata }], isError: true };
        o.goster(r.oge);
        return { content: [{ type: "text", text: "Result card shown in the chat." }] };
      },
    ),
  ];
  // CLI arka ucu aynı aracı yerel MCP ucuna kaydeder.
  return rememberLocalTools(
    createSdkMcpServer({ name: "workspace", version: "1.0.0", tools }),
    tools,
  );
}
