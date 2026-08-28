import type { ChatMessage, ChatRequest, ModelEvent, PluginFactory, ToolCallRequest, ToolSpec } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

/**
 * Anthropic Claude 原生 Messages API 适配器。
 * 兼容 OpenMizar 的 ChatRequest/ModelEvent 契约 + 工具调用(tool_use/tool_result)。
 * 非流式（单次 POST），产出 token/done/tool_call 事件。按官方 API 实现。
 */
export class AnthropicModel {
  constructor(private key: string, private baseURL: string, private defaultModel: string) {}

  async *streamChat(req: ChatRequest): AsyncGenerator<ModelEvent> {
    if (!this.key) { yield { type: "error", message: "缺少 Anthropic API Key" }; return; }
    const body = buildBody(req, this.defaultModel);
    let res: Response;
    try {
      res = await fetch(`${this.baseURL}/v1/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": this.key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify(body),
      });
    } catch (e: any) {
      yield { type: "error", message: String(e?.message ?? e) };
      return;
    }
    if (!res.ok) {
      const t = await res.text().catch(() => res.statusText);
      yield { type: "error", message: `${res.status}: ${t.slice(0, 300)}` };
      return;
    }
    const data = await res.json();
    const blocks = data?.content || [];
    let text = "";
    const calls: ToolCallRequest[] = [];
    for (const b of blocks) {
      if (b.type === "text") text += b.text;
      else if (b.type === "tool_use") calls.push({ id: b.id, name: b.name, args: b.input || {} });
    }
    if (text) yield { type: "token", delta: text };
    for (const c of calls) yield { type: "tool_call", call: c };
    yield { type: "done", text };
  }
}

/** 把 OpenMizar 请求转成 Anthropic Messages 结构。 */
function buildBody(req: ChatRequest, defaultModel: string) {
  const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
  const msgs: any[] = [];
  for (const m of req.messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      // 上一条 assistant 的 tool_use → 这里以 user 身份回 tool_result
      msgs.push({ role: "user", content: [{ type: "tool_result", tool_use_id: m.toolCallId, content: m.content }] });
      continue;
    }
    if (m.role === "assistant" && m.toolCalls?.length) {
      const content: any[] = m.content ? [{ type: "text", text: m.content }] : [];
      for (const tc of m.toolCalls) content.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.args });
      msgs.push({ role: "assistant", content });
      continue;
    }
    msgs.push({ role: m.role === "assistant" ? "assistant" : "user", content: [{ type: "text", text: m.content }] });
  }
  const body: any = {
    model: defaultModel,
    max_tokens: req.maxTokens ?? 4096,
    messages: msgs,
  };
  if (system) body.system = system;
  if (req.temperature !== undefined) body.temperature = req.temperature;
  if (req.tools?.length) {
    body.tools = req.tools.map(openaiToAnthropic);
  }
  return body;
}

function openaiToAnthropic(t: ToolSpec) {
  return {
    name: t.function.name,
    description: t.function.description,
    input_schema: t.function.parameters || { type: "object", properties: {} },
  };
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create(ctx) {
    const cfg = (ctx.config()?.["model"]?.["@openmizar/model-anthropic"] ?? {}) as Record<string, string>;
    const key = process.env.OPENMIZAR_ANTHROPIC_API_KEY || cfg.apiKey || "";
    const baseURL = process.env.OPENMIZAR_ANTHROPIC_BASE_URL || cfg.baseURL || "https://api.anthropic.com";
    const model = process.env.OPENMIZAR_ANTHROPIC_MODEL || cfg.model || "claude-sonnet-4-20250514";
    return new AnthropicModel(key, baseURL, model);
  },
};
