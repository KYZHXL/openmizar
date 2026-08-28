/* ============================================================
  模型提供商注册表 —— 兼容「所有 API」。
  OpenAI 兼容类（deepseek/openai/moonshot/dashscope/zhipu/siliconflow/ollama/openrouter…）
  走通用 OpenAI 兼容适配器；Anthropic 走原生 Messages API。
  Settings 里可一键切换；任何自定义 OpenAI 兼容端点也能填。
  ============================================================ */

export type ProviderKind = "openai" | "anthropic";

export interface ModelProvider {
  id: string;
  label: string;
  kind: ProviderKind;
  /** OpenAI 兼容适配器 id；Anthropic 用原生适配器 id */
  adapterId: string;
  baseURL: string;
  model: string;
  needsKey: boolean;
  doc?: string;
}

export const OPENAI_ADAPTER = "@openmizar/model-ds"; // 通用 OpenAI 兼容适配器
export const ANTHROPIC_ADAPTER = "@openmizar/model-anthropic";

export const MODEL_PROVIDERS: ModelProvider[] = [
  { id: "deepseek", label: "DeepSeek", kind: "openai", adapterId: OPENAI_ADAPTER, baseURL: "https://api.deepseek.com/v1", model: "deepseek-chat", needsKey: true, doc: "deepseek-chat / deepseek-reasoner，OpenAI 兼容" },
  { id: "openai", label: "OpenAI", kind: "openai", adapterId: OPENAI_ADAPTER, baseURL: "https://api.openai.com/v1", model: "gpt-4o-mini", needsKey: true, doc: "gpt-4o / gpt-4o-mini 等" },
  { id: "moonshot", label: "Moonshot · Kimi", kind: "openai", adapterId: OPENAI_ADAPTER, baseURL: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k", needsKey: true, doc: "moonshot-v1-8k / kimi" },
  { id: "dashscope", label: "通义千问 · DashScope", kind: "openai", adapterId: OPENAI_ADAPTER, baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus", needsKey: true, doc: "qwen-plus / qwen-max" },
  { id: "zhipu", label: "智谱 · GLM", kind: "openai", adapterId: OPENAI_ADAPTER, baseURL: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", needsKey: true, doc: "glm-4 / glm-4-flash" },
  { id: "siliconflow", label: "SiliconFlow", kind: "openai", adapterId: OPENAI_ADAPTER, baseURL: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct", needsKey: true, doc: "聚合开源模型" },
  { id: "openrouter", label: "OpenRouter", kind: "openai", adapterId: OPENAI_ADAPTER, baseURL: "https://openrouter.ai/api/v1", model: "anthropic/claude-3.5-sonnet", needsKey: true, doc: "聚合多模型" },
  { id: "ollama", label: "Ollama · 本地", kind: "openai", adapterId: OPENAI_ADAPTER, baseURL: "http://localhost:11434/v1", model: "llama3.2", needsKey: false, doc: "本地无 key" },
  { id: "anthropic", label: "Anthropic · Claude", kind: "anthropic", adapterId: ANTHROPIC_ADAPTER, baseURL: "https://api.anthropic.com", model: "claude-sonnet-4-20250514", needsKey: true, doc: "原生 Messages API" },
];

export function getProvider(id: string): ModelProvider | undefined {
  return MODEL_PROVIDERS.find((p) => p.id === id);
}

/** 从已存配置反推当前 provider（无则回退第一个）。 */
export function resolveProviderId(configModel: Record<string, any>): string {
  const active = configModel?.default as string;
  if (active === ANTHROPIC_ADAPTER) return "anthropic";
  // 匹配 baseURL 判定是哪个 OpenAI 兼容提供商
  const openaiCfg = configModel?.[OPENAI_ADAPTER] || {};
  const base = (openaiCfg.baseURL || "").toLowerCase();
  if (base.includes("dashboard.aliyuncs") || base.includes("aliyuncs")) return "dashscope";
  if (base.includes("moonshot")) return "moonshot";
  if (base.includes("bigmodel")) return "zhipu";
  if (base.includes("siliconflow")) return "siliconflow";
  if (base.includes("openrouter")) return "openrouter";
  if (base.includes("localhost") || base.includes("11434")) return "ollama";
  if (base.includes("openai.com")) return "openai";
  if (base.includes("deepseek")) return "deepseek";
  return "custom";
}
