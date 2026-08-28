import { useSyncExternalStore } from "react";
import type { AgentSpec } from "../../shared/contracts.js";
import type { HarnessEvent } from "../../shared/events.js";
import { DEFAULT_MISSION, statusColor, statusLabel } from "./seed";

export interface Subtask {
  label: string;
  state: "todo" | "doing" | "done";
}
export interface AgentView {
  id: string;
  name: string;
  role: string;
  color: string;
  model: string;
  status: "queued" | "running" | "blocked" | "done";
  progress: number;
  currentAction: string;
  plan: string[];
  subtasks: Subtask[];
  transcript: { role: "user" | "assistant"; text: string }[];
  tools: { name: string; state: string }[];
  terminal: { stream: "stdout" | "stderr"; text: string }[];
  artifactType?: string;
  artifact?: { title: string; sub: string };
  payload?: unknown;
  blocked?: { title: string; detail: string };
}

export interface OrchEvent {
  who: string;
  what: string;
  res: string;
  when: string;
  ctx: string;
}

interface Snapshot {
  ready: boolean;
  mission: { title: string; goal: string } | null;
  plan: { agents: unknown[]; tasks: unknown[] } | null;
  agents: Record<string, AgentView>;
  order: string[];
  logs: { id: string; line: string }[];
  orch: OrchEvent[];
  projects: any[];
  history: any[];
  kb: any[];
  files: any[];
  templates: any[];
  skills: any[];
  plugins: any[];
  projectTemplates: any[];
  externalPanels: any[];
  marketPlugins: any[];
  pendingFile: string | null;
}

function makeAgent(spec: AgentSpec): AgentView {
  return {
    id: spec.id,
    name: spec.name,
    role: spec.role,
    color: spec.color,
    model: spec.model,
    status: "queued",
    progress: 0,
    currentAction: "等待调度",
    plan: [],
    subtasks: [
      { label: "拆解与计划", state: "todo" },
      { label: "调用工具", state: "todo" },
      { label: "产出成品", state: "todo" },
    ],
    transcript: [],
    tools: [],
    terminal: [],
    artifactType: byRole(spec.role),
  };
}

/** 依角色推断成品类型（与后端 byRole 一致），让成品从启动即显示。 */
function byRole(role: string): string {
  if (/数据|看板/.test(role)) return "board";
  if (/文档|接入|指南/.test(role)) return "doc";
  if (/测试|端到端/.test(role)) return "tests";
  if (/发布|交付流水线/.test(role)) return "deploy";
  return "hero";
}

class Store {
  private snapshot: Snapshot = { ready: false, mission: null, plan: null, agents: {}, order: [], logs: [], orch: [], projects: [], history: [], kb: [], files: [], templates: [], skills: [], plugins: [], projectTemplates: [], externalPanels: [], marketPlugins: [], pendingFile: null };
  private listeners = new Set<() => void>();
  private started = false;
  private subscribed = false;
  private logSeq = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.snapshot;

  private set(partial: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...partial };
    for (const fn of this.listeners) fn();
  }

  private addAgent(spec: AgentSpec) {
    if (this.snapshot.agents[spec.id]) return;
    const agents = { ...this.snapshot.agents, [spec.id]: makeAgent(spec) };
    const order = [...this.snapshot.order, spec.id];
    this.set({ agents, order });
    this.pushOrch(spec.name, "加入舰队", `· ${spec.role}`, statusColor.running);
  }

  private pushOrch(who: string, what: string, res: string, ctx: string) {
    const when = new Date().toTimeString().slice(0, 8);
    const orch = [...this.snapshot.orch, { who, what, res, when, ctx }].slice(-30);
    this.set({ orch });
  }

  private pushLog(line: string) {
    const logs = [...this.snapshot.logs, { id: String(this.logSeq++), line }].slice(-80);
    this.set({ logs });
  }

  start() {
    if (!this.subscribed) {
      this.subscribed = true;
      window.openmizar.onEvent((e) => this.apply(e));
    }
    if (this.started) return;
    this.started = true;
    void this.startMission(DEFAULT_MISSION as never);
    void this.loadProjects();
    void this.loadKb();
    void this.loadFiles();
    void this.loadTemplates();
    void this.loadSkills();
    void this.loadPlugins();
    void this.loadProjectTemplates();
    void this.loadExternalPanels();
    void this.loadMarketPlugins();
  }

  private startMission(mission: unknown) {
    void window.openmizar.invoke({ type: "startMission", mission: mission as never });
  }

  /** 清空本地产量并重跑任务（切换模型适配器等场景）。 */
  restart() {
    this.set({ ready: false, mission: null, agents: {}, order: [], logs: [], orch: [] });
    this.startMission(DEFAULT_MISSION as never);
  }

  private apply(e: HarnessEvent) {
    const s = this.snapshot;
    switch (e.type) {
      case "MissionStarted": {
        const agents = { ...s.agents };
        const order = [...s.order];
        for (const a of e.agents) {
          if (!agents[a.id]) {
            agents[a.id] = makeAgent(a);
            order.push(a.id);
            this.pushOrch(a.name, "接收母任务", `· ${a.role}`, statusColor.signal ?? statusColor.running);
          }
        }
        this.set({ ready: true, mission: { title: e.title, goal: e.goal }, agents, order });
        break;
      }
      case "AgentCreated":
        this.addAgent(e.agent);
        break;
      case "AgentStarted": {
        const a = s.agents[e.agentId];
        if (!a) break;
        this.set({
          agents: { ...s.agents, [e.agentId]: { ...a, status: "running", plan: e.plan || a.plan } },
        });
        break;
      }
      case "AgentToken": {
        const a = s.agents[e.agentId];
        if (!a) break;
        const t = a.transcript;
        const last = t[t.length - 1];
        const transcript =
          last && last.role === "assistant"
            ? [...t.slice(0, -1), { ...last, text: last.text + e.delta }]
            : [...t, { role: "assistant", text: e.delta }];
        this.set({ agents: { ...s.agents, [e.agentId]: { ...a, transcript } } });
        break;
      }
      case "AgentToolCall": {
        const a = s.agents[e.agentId];
        if (!a) break;
        const tools = a.tools.filter((t) => t.name !== e.toolName);
        tools.push({ name: e.toolName, state: e.state });
        this.set({ agents: { ...s.agents, [e.agentId]: { ...a, tools } } });
        break;
      }
      case "ToolExecuted": {
        const a = s.agents[e.agentId];
        if (!a) break;
        const line = `${e.ok ? "✓" : "✗"} ${e.callId} · ${e.durationMs}ms`;
        const terminal = [...a.terminal, { stream: "stdout" as const, text: line }].slice(-60);
        this.set({ agents: { ...s.agents, [e.agentId]: { ...a, terminal } } });
        this.pushOrch(a.name, "工具执行", line, e.ok ? statusColor.teal : statusColor.rose);
        break;
      }
      case "SubtaskState": {
        const a = s.agents[e.agentId];
        if (!a) break;
        const subtasks = a.subtasks.map((x) => (x.label === e.label ? { ...x, state: e.state } : x));
        this.set({ agents: { ...s.agents, [e.agentId]: { ...a, subtasks } } });
        break;
      }
      case "AgentStatus": {
        const a = s.agents[e.agentId];
        if (!a) break;
        this.set({
          agents: {
            ...s.agents,
            [e.agentId]: { ...a, status: e.status, progress: e.progress, currentAction: e.currentAction },
          },
        });
        break;
      }
      case "MissionPlanned":
        this.set({ plan: e.plan as never });
        break;
      case "DeliverableUpdated": {
        const a = s.agents[e.agentId];
        if (!a) break;
        this.set({
          agents: {
            ...s.agents,
            [e.agentId]: { ...a, artifactType: e.artifactType, artifact: { title: e.title, sub: e.sub }, payload: e.payload },
          },
        });
        break;
      }
      case "AgentBlocked": {
        const a = s.agents[e.agentId];
        if (!a) break;
        this.set({
          agents: { ...s.agents, [e.agentId]: { ...a, blocked: { title: e.title, detail: e.detail } } },
        });
        this.pushOrch(a.name, "阻塞", e.title, statusColor.rose);
        break;
      }
      case "AgentCompleted": {
        const a = s.agents[e.agentId];
        if (!a) break;
        this.set({
          agents: { ...s.agents, [e.agentId]: { ...a, status: "done", artifactType: e.artifactType, artifact: e.artifact } },
        });
        this.pushOrch(a.name, "完成交付", e.artifact.title, statusColor.teal);
        break;
      }
      case "MemoryWrite":
        break;
      case "Log": {
        const a = s.agents[e.agentId];
        if (a) {
          const terminal = [...a.terminal, { stream: e.stream, text: e.text }].slice(-60);
          this.set({ agents: { ...s.agents, [e.agentId]: { ...a, terminal } } });
        } else {
          this.pushLog(e.text);
        }
        break;
      }
      case "ProjectChanged": {
        // 多项目：更新索引并按项目重载各面板数据
        if ((e as any).projects) this.set({ projects: (e as any).projects });
        void this.loadKb();
        void this.loadFiles();
        void this.loadHistory("");
        void this.loadSkills();
        void this.loadPlugins();
        break;
      }
      case "PluginsChanged": {
        void this.loadPlugins();
        break;
      }
    }
  }

  sendPrompt(agentId: string, text: string) {
    const a = this.snapshot.agents[agentId];
    if (!a) return;
    const transcript = [...a.transcript, { role: "user" as const, text }];
    this.set({ agents: { ...this.snapshot.agents, [agentId]: { ...a, transcript } } });
    window.openmizar.send({ type: "sendPrompt", agentId, text });
  }

  designAgent(goal: string, role = "", count = 2) {
    window.openmizar.send({ type: "designAgent", goal, role, count });
  }

  resolveBlock(agentId: string, answer: string) {
    window.openmizar.send({ type: "resolveBlock", agentId, answer });
  }

  selectAgent(agentId: string) {
    window.openmizar.send({ type: "selectAgent", agentId });
  }

  getConfig() {
    return window.openmizar.invoke<Record<string, unknown>>({ type: "getConfig" });
  }

  setModelConfig(modelId: string, config: Record<string, unknown>) {
    window.openmizar.send({ type: "setModelConfig", modelId, config });
  }

  // ---- 办公室数据 ----
  async loadProjects() {
    const projects = await window.openmizar.invoke({ type: "listProjects" });
    this.set({ projects: (projects as any[]) || [] });
  }
  async switchProject(id: string) {
    await window.openmizar.invoke({ type: "switchProject", projectId: id });
    await this.afterProjectChange();
  }
  async createProject(title: string, goal = "", templateId?: string) {
    await window.openmizar.invoke({ type: "createProject", title, goal, templateId });
    await this.afterProjectChange();
  }
  async delProject(id: string) {
    await window.openmizar.invoke({ type: "deleteProject", id });
    await this.afterProjectChange();
  }
  private async afterProjectChange() {
    await this.loadProjects();
    await this.loadKb();
    await this.loadFiles();
    await this.loadHistory("");
    void this.loadSkills();
    void this.loadPlugins();
    void this.loadExternalPanels();
    // 在新项目工作区开始一个匹配该项目目标的任务
    const active = this.snapshot.projects.find((p: any) => p.active) || this.snapshot.projects[0];
    this.set({ ready: false, mission: null, agents: {}, order: [], logs: [], orch: [] });
    this.startMission({
      title: active?.title || "新任务",
      goal: active?.goal || DEFAULT_MISSION.goal,
      deliverable: { type: "hero" },
      agents: [],
    } as never);
  }
  async delHistory(id: string) {
    await window.openmizar.invoke({ type: "deleteHistory", id });
    await this.loadHistory("");
  }
  async delDoc(id: string) {
    await window.openmizar.invoke({ type: "deleteDoc", id });
    await this.loadKb();
  }
  async delFile(name: string) {
    await window.openmizar.invoke({ type: "deleteFile", name });
    await this.loadFiles();
  }
  async loadHistory(projectId: string) {
    const history = await window.openmizar.invoke({ type: "listHistory", projectId });
    this.set({ history: (history as any[]) || [] });
  }
  async loadKb() {
    const kb = await window.openmizar.invoke({ type: "kbList" });
    this.set({ kb: (kb as any[]) || [] });
  }
  async loadFiles() {
    const files = await window.openmizar.invoke({ type: "listFiles" });
    this.set({ files: (files as any[]) || [] });
  }
  openFile(path: string) {
    return window.openmizar.invoke<{ kind: string; html?: string; text?: string }>({ type: "openFile", path });
  }
  saveDocxEdits(path: string, html: string) {
    return window.openmizar.invoke({ type: "saveDocxEdits", path, html }).then(() => this.loadFiles());
  }
  listPdfForm(path: string) {
    return window.openmizar.invoke<{ data?: { fields: any[] } }>({ type: "listPdfForm", path });
  }
  fillPdfForm(path: string, values: Record<string, string>) {
    return window.openmizar.invoke({ type: "fillPdfForm", path, values }).then(() => this.loadFiles());
  }
  recalcXlsx(path: string) {
    return window.openmizar.invoke<{ data?: { engine: string; msg: string; computed?: Record<string, any> } }>({ type: "recalcXlsx", path }).then((r) => r?.data);
  }
  renderTemplate(tpl: string, path: string, data: Record<string, string>) {
    return window.openmizar.invoke({ type: "renderTemplate", tpl, path, data }).then(() => this.loadFiles());
  }
  ocrRecognize(path: string, lang = "chi_sim+eng") {
    return window.openmizar.invoke<{ ok: boolean; text?: string; confidence?: number; error?: string }>({ type: "ocrRecognize", path, lang });
  }
  renderPptxPages(path: string) {
    return window.openmizar.invoke<{ ok: boolean; pdfBase64?: string; msg?: string }>({ type: "renderPptxPages", path });
  }
  docxComments(path: string, comments: { author: string; text: string }[], author = "OpenMizar") {
    return window.openmizar.invoke({ type: "docxComments", path, comments, author }).then(() => this.loadFiles());
  }
  docxTrackChanges(path: string, content: string, author = "OpenMizar") {
    return window.openmizar.invoke({ type: "docxTrackChanges", path, content, author }).then(() => this.loadFiles());
  }
  async loadTemplates() {
    const templates = await window.openmizar.invoke({ type: "listTemplates" });
    this.set({ templates: (templates as any[]) || [] });
  }
  async loadSkills() {
    const skills = await window.openmizar.invoke({ type: "listSkills" });
    this.set({ skills: (skills as any[]) || [] });
  }
  async loadProjectTemplates() {
    const projectTemplates = await window.openmizar.invoke({ type: "listProjectTemplates" });
    this.set({ projectTemplates: (projectTemplates as any[]) || [] });
  }
  async saveTemplateAs(name: string) {
    await window.openmizar.invoke({ type: "saveTemplateAs", name });
    await this.loadProjectTemplates();
  }
  async deleteTemplate(id: string) {
    await window.openmizar.invoke({ type: "deleteTemplate", id });
    await this.loadProjectTemplates();
  }
  async loadPlugins() {
    const plugins = await window.openmizar.invoke({ type: "listPlugins" });
    this.set({ plugins: (plugins as any[]) || [] });
  }
  async loadExternalPanels() {
    const externalPanels = await window.openmizar.invoke({ type: "listExternalPanels" });
    this.set({ externalPanels: (externalPanels as any[]) || [] });
  }
  async loadMarketPlugins() {
    const marketPlugins = await window.openmizar.invoke({ type: "listMarketPlugins" });
    this.set({ marketPlugins: (marketPlugins as any[]) || [] });
  }
  async installMarketPlugin(id: string) {
    await window.openmizar.invoke({ type: "installMarketPlugin", id });
    await this.loadPlugins();
  }
  async installPlugin(pkg: { name: string; category: string; description?: string; code?: string }) {
    await window.openmizar.invoke({ type: "createPlugin", plugin: pkg });
    await this.loadPlugins();
  }
  async removePlugin(id: string) {
    await window.openmizar.invoke({ type: "removePlugin", id });
    await this.loadPlugins();
  }
  async exportPlugin(id: string) {
    return window.openmizar.invoke<{ ok: boolean; path?: string; error?: string }>({ type: "exportPlugin", id });
  }
  async importPluginZip(name: string, base64: string) {
    await window.openmizar.invoke({ type: "importPlugin", input: { name, base64 } });
    await this.loadPlugins();
  }
  kbAdd(title: string, content: string) {
    return window.openmizar.invoke({ type: "kbAdd", title, content }).then(() => this.loadKb());
  }
  runQuickTool(kind: string, input: string) {
    window.openmizar.send({ type: "runQuickTool", kind, input });
  }
  generateCode(req: string, lang?: string) {
    return window.openmizar.invoke<{ ok: boolean; file?: string; code?: string; lang?: string; fallback?: boolean; error?: string }>({ type: "generateCode", req, lang });
  }
  runCode(file: string) {
    return window.openmizar.invoke<{ ok: boolean; output?: string; msg?: string }>({ type: "runCode", file });
  }
  listProviders() {
    return window.openmizar.invoke<{ id: string; label: string; kind: string; adapterId: string; baseURL: string; model: string; needsKey: boolean }[]>({ type: "listProviders" });
  }
  testModelAdapter(cfg: { adapterId: string; baseURL?: string; apiKey?: string; model?: string }) {
    return window.openmizar.invoke<{ ok: boolean; text?: string; error?: string }>({ type: "testModelAdapter", cfg });
  }
  /** 请求在文件面板打开某个文件（recent-file / 代码生成跳转）。 */
  requestOpenFile(name: string) {
    this.set({ pendingFile: name });
  }
  clearRequestedFile() {
    this.set({ pendingFile: null });
  }
}

export const store: Store = new Store();
export function useStore(): Snapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
export function useAgent(id: string): AgentView | undefined {
  return useStore().agents[id];
}
