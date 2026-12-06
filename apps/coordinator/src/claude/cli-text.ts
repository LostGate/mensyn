// Araçsız, tek atışlık metin çağrısı (başlık, özet): kurulu `claude` ile, oturum diske yazılmadan.
import { runOnce, type OnceOptions, type OnceResult } from "./cli-process";

export interface TextCall {
  model: string;
  prompt: string;
  /** Verilmezse Claude Code'un kendi istemi kullanılır. */
  systemPrompt?: string;
  env: Record<string, string | undefined>;
  /** Oturumlar arası listede görünen ad. */
  name?: string;
  abortSignal?: AbortSignal;
  /** Düşünme açık kalsın mı. Varsayılan: kapalı (kısa işlerde saniyeler kazandırır). */
  thinking?: boolean;
  maxTurns?: number;
}

export type OnceRunner = (options: OnceOptions) => Promise<OnceResult>;

/** Modelin yanıt metni; hata, iptal ve limit durumunda fırlatır. */
export async function cliText(call: TextCall, run: OnceRunner = runOnce): Promise<string> {
  const r = await run({
    cwd: process.cwd(),
    env: call.env,
    model: call.model,
    prompt: call.prompt,
    tools: [],
    settingSources: [],
    thinkingOff: !call.thinking,
    ...(call.systemPrompt !== undefined ? { systemPrompt: call.systemPrompt } : {}),
    ...(call.name ? { name: call.name } : {}),
    ...(call.abortSignal ? { abortSignal: call.abortSignal } : {}),
    ...(call.maxTurns !== undefined ? { maxTurns: call.maxTurns } : {}),
  });
  return r.text;
}
