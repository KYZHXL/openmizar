// =============================================================
// OpenMizar · 事件流 / 命令契约（UI ↔ harness 的公共语言）
// =============================================================

import type { AgentSpec, TaskPlan } from "./contracts.js";

/** harness → renderer 的事件流 */
export type HarnessEvent =
  | { type: "MissionStarted"; missionId: string; title: string; goal: string; agents: AgentSpec[] }
  | { type: "MissionPlanned"; missionId: string; plan: TaskPlan }
  | { type: "AgentCreated"; agent: AgentSpec }
  | { type: "AgentStarted"; missionId: string; agentId: string; name: string; role: string; plan: string[] }
  | { type: "AgentToken"; agentId: string; delta: string }
  | { type: "AgentToolCall"; agentId: string; callId: string; toolName: string; args: unknown; state: "run" | "ok" | "blocked" | "error" }
  | { type: "ToolExecuted"; agentId: string; callId: string; ok: boolean; durationMs: number; result?: unknown; error?: string }
  | { type: "SubtaskState"; agentId: string; label: string; state: "todo" | "doing" | "done" }
  | { type: "AgentStatus"; agentId: string; status: "running" | "queued" | "blocked" | "done"; progress: number; currentAction: string }
  | { type: "DeliverableUpdated"; agentId: string; artifactType: string; title: string; sub: string; progress: number; payload?: unknown }
  | { type: "AgentBlocked"; agentId: string; title: string; detail: string }
  | { type: "AgentCompleted"; agentId: string; artifactType: string; artifact: { title: string; sub: string }; payload?: string }
  | { type: "MemoryWrite"; agentId: string; key: string }
  | { type: "Log"; agentId: string; stream: "stdout" | "stderr"; text: string }
  | { type: "ProjectChanged"; projectId?: string; title?: string; projects?: unknown[] }
  | { type: "PluginsChanged"; plugins?: unknown[] };

/** renderer → harness 的命令 */
export type RendererCommand =
  | { type: "startMission"; mission: MissionSpec }
  | { type: "sendPrompt"; agentId: string; text: string }
  | { type: "selectAgent"; agentId: string }
  | { type: "setModelConfig"; modelId: string; config: Record<string, unknown> }
  | { type: "getConfig" }
  | { type: "designAgent"; goal: string; role: string; count?: number }
  | { type: "resolveBlock"; agentId: string; answer: string }
  | { type: "abortMission"; missionId: string }
  // 办公室拓展
  | { type: "listProjects" }
  | { type: "openProject"; projectId: string }
  | { type: "createProject"; title: string; goal?: string; templateId?: string }
  | { type: "switchProject"; projectId: string }
  | { type: "listProjectTemplates" }
  | { type: "saveTemplateAs"; name: string }
  | { type: "deleteTemplate"; id: string }
  | { type: "listHistory"; projectId: string }
  | { type: "kbList" }
  | { type: "kbAdd"; title: string; content: string }
  | { type: "kbSearch"; q: string }
  | { type: "listTemplates" }
  | { type: "listSkills" }
  | { type: "createPlugin"; plugin: { id?: string; name: string; version?: string; category: string; description?: string; code?: string } }
  | { type: "listPlugins" }
  | { type: "listMarketPlugins" }
  | { type: "installMarketPlugin"; id: string }
  | { type: "listExternalPanels" }
  | { type: "removePlugin"; id: string }
  | { type: "exportPlugin"; id: string }
  | { type: "importPlugin"; input: { name?: string; base64?: string; path?: string } }
  | { type: "debugState" }
  | { type: "runQuickTool"; kind: string; input: string }
  | { type: "generateCode"; req: string; lang?: string }
  | { type: "runCode"; file: string }
  | { type: "listFiles" }
  | { type: "deleteProject"; id: string }
  | { type: "deleteHistory"; id: string }
  | { type: "deleteDoc"; id: string }
  | { type: "deleteFile"; name: string }
  | { type: "openFile"; path: string }
  | { type: "saveDocxEdits"; path: string; html: string }
  | { type: "listPdfForm"; path: string }
  | { type: "fillPdfForm"; path: string; values: Record<string, string> }
  | { type: "recalcXlsx"; path: string }
  | { type: "renderTemplate"; tpl: string; path: string; data: Record<string, string> }
  | { type: "ocrRecognize"; path: string; lang?: string }
  | { type: "renderPptxPages"; path: string }
  | { type: "docxComments"; path: string; author?: string; line?: string; comments?: { author: string; text: string }[] }
  | { type: "docxTrackChanges"; path: string; content: string; author?: string }
  | { type: "testModel" }
  | { type: "listProviders" }
  | { type: "testModelAdapter"; cfg: { adapterId: string; baseURL?: string; apiKey?: string; model?: string } };

export interface MissionSpec {
  title: string;
  goal: string;
  deliverable?: { type: string; spec?: unknown };
  agents: AgentSpec[];
}
