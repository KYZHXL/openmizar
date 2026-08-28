import type { ChatRequest, ChatMessage, ModelEvent, PluginFactory, ToolCallRequest } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

/**
 * DeepSeek (OpenAI 兼容) 模型适配器。
 * 需配置 OPENMIZAR_DS_API_KEY；BASE_URL 默认 https://api.deepseek.com/v1。
 */
export class DeepSeekModel {
  constructor(private key: string, private baseURL: string, private defaultModel: string) {}

  async *streamChat(req: ChatRequest): AsyncGenerator<ModelEvent> {
    const url = `${this.baseURL}/chat/completions`;
    // req.model 是插件 id，真正发给 API 的模型名固定在 defaultModel
    const body = {
      model: this.defaultModel,
      messages: req.messages,
      stream: true,
      temperature: req.temperature ?? 0.4,
      max_tokens: req.maxTokens ?? 2048,
      ...(req.tools?.length ? { tools: req.tools, tool_choice: "auto" } : {}),
    };

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.key}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => res.statusText);
      yield { type: "error", message: `${res.status}: ${t}` };
      return;
    }
    if (!res.body) return;

    const acc: Record<number, { id: string; name: string; args: string }> = {};
    let text = "";
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";

    // 逐块 SSE 解析
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const s = line.trim();
        if (!s.startsWith("data:")) continue;
        const data = s.slice(5).trim();
        if (data === "[DONE]") continue;
        let j: any;
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        const choice = j.choices?.[0];
        const delta = choice?.delta;
        if (delta?.content) {
          text += delta.content;
          yield { type: "token", delta: delta.content };
        }
        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            const i = tc.index ?? 0;
            acc[i] = acc[i] || { id: "", name: "", args: "" };
            if (tc.id) acc[i].id = tc.id;
            if (tc.function?.name) acc[i].name += tc.function.name;
            if (tc.function?.arguments) acc[i].args += tc.function.arguments;
          }
        }
      }
    }

    // 产出累计的工具调用
    const calls: ToolCallRequest[] = Object.values(acc)
      .filter((c) => c.name)
      .map((c, i) => ({
        id: c.id || `call_${i}`,
        name: c.name,
        args: safeParse(c.args),
      }));
    if (calls.length) {
      for (const call of calls) yield { type: "tool_call", call };
      yield { type: "done", text };
    } else {
      yield { type: "done", text };
    }
  }
}

function safeParse(s: string): Record<string, unknown> {
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create(ctx) {
    const cfg = (ctx.config()?.["model"]?.["@openmizar/model-ds"] ?? {}) as Record<string, string>;
    const key = process.env.OPENMIZAR_DS_API_KEY || cfg.apiKey || "";
    const baseURL = process.env.OPENMIZAR_DS_BASE_URL || cfg.baseURL || "https://api.deepseek.com/v1";
    const model = process.env.OPENMIZAR_DS_MODEL || cfg.model || "deepseek-chat";
    return new DeepSeekModel(key, baseURL, model);
  },
};
