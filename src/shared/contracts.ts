// =============================================================
// OpenMizar · 共享契约（单一事实源）
// 一切皆插件：model / agent / tool / memory / ui-panel 五大类。
// 只被 main、renderer、以及所有插件引用 —— 不引入任何运行时依赖。
// =============================================================

export type PluginCategory = "model" | "agent" | "tool" | "memory" | "ui-panel";

export interface PluginManifest {
  id: string; // "@openmizar/model-sim"
  name: string; // 人类可读名
  version: string; // semver
  category: PluginCategory;
  description?: string;
  entry: string; // 插件入口模块（相对插件目录）
  capabilities?: string[]; // ["streaming","function-calling","subtask"]
  deps?: string[]; // 需先激活的插件 id
  config?: Record<string, unknown>;
  /** 模型适配器 */
  model?: { baseURL?: string; defaultModel?: string; needsKey?: boolean };
  /** agent loop */
  agent?: { loop: "single" | "multi"; default?: boolean };
  /** ui-panel */
  panel?: { mount: "workbench" | "manage" | "dock"; title?: string; icon?: string; order?: number };
}

export interface PluginFactory {
  manifest: PluginManifest;
  create(ctx: RuntimeContext): unknown;
}

export interface RuntimeContext {
  config: () => Record<string, unknown>;
  log: (agentId: string, stream: "stdout" | "stderr", text: string) => void;
}

// ----- 模型适配器 ModelAdapter -----
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolCalls?: ToolCallRequest[];
}

export interface ToolCallRequest {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolSpec[];
  temperature?: number;
  maxTokens?: number;
}

export type ModelEvent =
  | { type: "token"; delta: string }
  | { type: "tool_call"; call: ToolCallRequest }
  | { type: "done"; text: string; usage?: { tokens: number } }
  | { type: "error"; message: string };

export interface ModelAdapter {
  manifest: PluginManifest;
  streamChat(req: ChatRequest, ctx: RuntimeContext): AsyncIterable<ModelEvent>;
}

// ----- 工具 Tool -----
export interface ToolContext {
  agentId: string;
  missionId: string;
  signal: AbortSignal;
  emit: (evt: unknown) => void;
  /** 供「智能体设计」等工具在主控中动态扩编子智能体 */
  spawnAgent?: (spec: AgentSpec) => void;
}

export interface ToolResult {
  ok: boolean;
  data?: unknown;
  error?: string;
  meta?: Record<string, unknown>;
}

export interface Tool {
  manifest: PluginManifest;
  spec(): ToolSpec;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}

// ----- 记忆 MemoryBackend -----
export interface MemoryEntry {
  key: string;
  value: unknown;
  agentId?: string;
  ts: number;
}

export interface MemoryBackend {
  manifest: PluginManifest;
  write(entry: MemoryEntry): Promise<void>;
  read(key: string): Promise<MemoryEntry | undefined>;
  search(query: string, opts?: { limit?: number }): Promise<MemoryEntry[]>;
  list(opts?: { limit?: number }): Promise<MemoryEntry[]>;
}

// ----- AgentLoop / 任务计划 -----
export interface AgentSpec {
  id: string;
  name: string;
  role: string;
  color: string;
  model: string;
  tools: string[];
  /** 来自哪个智能体模板（可选） */
  template?: string;
  /** 该智能体交付的成品类型 */
  deliverableType?: string;
}

export interface Task {
  id: string;
  title: string;
  agentId: string;
  deps: string[];
  desc: string;
}

/** 拆解产出的计划：若干智能体 + 带依赖的任务图 */
export interface TaskPlan {
  agents: AgentSpec[];
  tasks: Task[];
}

export interface Mission {
  id: string;
  title: string;
  goal: string;
  deliverable?: { type: string; spec?: unknown };
  agents: AgentSpec[];
  plan?: TaskPlan;
}

export interface AgentContext {
  mission: Mission;
  agents: Record<string, AgentRuntime>;
  resolve: (category: string, id: string) => unknown;
  memory: MemoryBackend | undefined;
  emit: (evt: unknown) => void;
  signal: AbortSignal;
  toolContext: (agentId: string) => ToolContext;
  /** MCP 外部工具 id（动态注册），追加到 agent 可调用工具集 */
  mcpTools?: string[];
  /** 磁盘热装载插件注册的工具 id（自改装能力），同样追加到 agent 可调用工具集 */
  dynamicTools?: string[];
}

export interface AgentRuntime {
  spec: AgentSpec;
  status: "queued" | "running" | "blocked" | "done";
  progress: number;
  currentAction: string;
  plan: string[];
  subtasks: { label: string; state: "todo" | "doing" | "done" }[];
  transcript: { role: "user" | "assistant"; text: string }[];
  tools: { name: string; state: "run" | "ok" | "blocked" | "error" }[];
  terminal: { stream: "stdout" | "stderr"; text: string }[];
  artifactType?: string;
  artifact?: { title: string; sub: string };
  payload?: unknown;
  blocked?: { title: string; detail: string };
}

export interface AgentLoop {
  manifest: PluginManifest;
  run(mission: Mission, ctx: AgentContext): Promise<void>;
}

// ----- UI 面板 UIPanel（renderer 侧，类型仅供参考） -----
export interface UIPanelProps {
  bus: {
    subscribe: (fn: (e: unknown) => void) => () => void;
  };
  commands: {
    send: (cmd: unknown) => void;
    invoke: <R = unknown>(cmd: unknown) => Promise<R>;
  };
  store: {
    getSnapshot: () => unknown;
    subscribe: (fn: () => void) => () => void;
  };
  useAgent: (id: string) => unknown;
}
