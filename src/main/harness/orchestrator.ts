import { EventBus } from "./event-bus.js";
import { PluginRegistry } from "./plugin-registry.js";
import { loadPluginFromDir, loadPluginsFromDir, listPluginDirs } from "./plugin-loader.js";
import { loadDshPluginsFromDir } from "../compat/dsh.js";
import { writeFile, mkdir, rm, readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { join, dirname } from "node:path";
import * as P from "../projects.js";
import type { ProjectMeta } from "../projects.js";
import { getTemplate, skillFile, skillSlug, projectSkillsDir, PROJECT_TEMPLATES, listCustomTemplates, saveCustomTemplate, deleteCustomTemplate, resolveTemplate, slugTemplate } from "../project-templates.js";
import { PLUGIN_MARKET, getMarketPlugin } from "../plugin-market.js";
import { MODEL_PROVIDERS, ANTHROPIC_ADAPTER, OPENAI_ADAPTER } from "../providers.js";
import type {
  AgentContext,
  AgentRuntime,
  AgentSpec,
  MemoryBackend,
  Mission,
  ModelAdapter,
  RuntimeContext,
  TaskPlan,
  Tool,
  ToolContext,
} from "../../shared/contracts.js";
import type { HarnessEvent, RendererCommand } from "../../shared/events.js";
import { AGENT_TEMPLATES, makeSpec } from "../templates.js";
import { setupMcpTools } from "../mcp.js";
import { pptxToPdf } from "../liboffice.js";

interface MissionRuntime {
  id: string;
  spec: Mission & { agents: AgentSpec[] };
  agents: Map<string, AgentRuntime>;
  aborted: boolean;
  abort: AbortController;
}

export function defaultMission(): Mission & { agents: AgentSpec[] } {
  return {
    id: "mission-" + Date.now(),
    title: "Agent 工作台 v1.0 并行交付",
    goal: "搭建产品官网首屏，并并行推进数据看板与接入文档。",
    deliverable: { type: "hero", spec: { title: "Agent 工作台" } },
    agents: [],
  };
}

const QUICK_TOOLS: Record<string, { template: string; label: string }> = {
  summarize: { template: "Lena", label: "文档总结" },
  translate: { template: "Lena", label: "翻译" },
  code: { template: "Aria", label: "代码生成" },
  analyze: { template: "Chen", label: "表格处理" },
};

export class Orchestrator {
  private registry: PluginRegistry;
  private bus: EventBus;
  private config: Record<string, unknown>;
  private missions = new Map<string, MissionRuntime>();
  private memory: any;
  private fs: any;
  private runtime: RuntimeContext;
  private persist: (cfg: Record<string, unknown>) => void;
  private currentProjectId: string | null = null;
  private activeProject: ProjectMeta | null = null;
  private mcpIds: string[] = [];
  private scopedIds = ["@openmizar/memory-json", "@openmizar/tool-fs", "@openmizar/tool-office", "@openmizar/tool-ocr", "@openmizar/tool-knowledge", "@openmizar/tool-skill"];
  private dynamicToolIds: string[] = [];

  constructor(opts: {
    registry: PluginRegistry;
    bus: EventBus;
    config: Record<string, unknown>;
    persist?: (cfg: Record<string, unknown>) => void;
  }) {
    this.registry = opts.registry;
    this.bus = opts.bus;
    this.config = opts.config;
    this.persist = opts.persist ?? (() => {});
    this.runtime = {
      config: () => this.config,
      log: (agentId, stream, text) => this.bus.emit({ type: "Log", agentId, stream, text }),
    };
  }

  async boot() {
    // 建立/激活默认项目，并让作用域插件指向它（多项目工作区）
    const ud = this.config.userData as string;
    const active = await P.ensureProject(ud, "默认项目", "在默认项目中开始一个任务。");
    this.activeProject = active;
    this.applyProjectDir();

    this.registry.activateAll(this.runtime);
    const memEntry = this.registry.byCategory("memory")[0];
    if (memEntry) this.memory = memEntry.instance;
    this.fs = this.registry.get("@openmizar/tool-fs")?.instance;
    this.bus.on((e) => this.applyEvent(e));
    this.mcpIds = await setupMcpTools(this.registry, this.config, (t) =>
      this.bus.emit({ type: "Log", agentId: "mcp", stream: "stdout", text: t })
    );
    this.bindPluginSdk();
    await this.reloadPlugins();
  }

  /** 把当前活跃项目目录写入 config，供作用域插件取用。 */
  private applyProjectDir() {
    const ud = this.config.userData as string;
    const id = this.activeProject?.id;
    this.config.projectDir = id ? P.projectDir(ud, id) : ud;
    this.config.workspaceDir = id ? P.projectWorkspace(ud, id) : join(ud, "workspace");
  }

  private recreateScoped() {
    this.registry.recreate(this.scopedIds, this.runtime);
    const memEntry = this.registry.byCategory("memory")[0];
    if (memEntry) this.memory = memEntry.instance;
    this.fs = this.registry.get("@openmizar/tool-fs")?.instance;
  }

  private async emitProjectChanged() {
    this.bus.emit({ type: "ProjectChanged", projectId: this.activeProject?.id, title: this.activeProject?.title, projects: await P.listProjects(this.config.userData as string) } as never);
  }

  // ---- 自改装：插件热装载 / 插件服务 ----
  private pluginsDir(): string {
    const ud = this.config.userData as string;
    const pid = this.activeProject?.id;
    return pid ? join(P.projectDir(ud, pid), "plugins") : join(ud, "plugins");
  }

  private async reloadPlugins() {
    const ud = this.config.userData as string;
    const dirs = [join(ud, "plugins"), this.activeProject ? join(P.projectDir(ud, this.activeProject.id), "plugins") : ""];
    const ids: string[] = [];
    for (const d of dirs) {
      if (!d) continue;
      const loaded = await loadPluginsFromDir(d, this.registry, this.runtime);
      for (const m of loaded) if (m.category === "tool") ids.push(m.id);
    }
    // 兼容：DeepSeek Harness 风格插件（userData/dsh/*，Cordis apply 约定）
    const dshIds = await loadDshPluginsFromDir(join(ud, "dsh"), this.registry, this.runtime);
    ids.push(...dshIds);
    this.dynamicToolIds = [...new Set(ids)];
  }

  async installPlugin(pkg: { id?: string; name: string; version?: string; category: string; description?: string; code?: string }) {
    const id = pkg.id || "plug-" + Date.now().toString(36);
    const dir = join(this.pluginsDir(), id);
    await mkdir(dir, { recursive: true });
    const code = pkg.code || pluginTemplate(pkg.category, pkg.name, id);
    const manifest = {
      id: "@openmizar/" + id,
      name: pkg.name,
      version: pkg.version || "0.1.0",
      category: pkg.category,
      description: pkg.description || "",
      entry: "index.mjs",
    };
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
    await writeFile(join(dir, "index.mjs"), code, "utf8");
    // 声明 ESM，保证 Node 以 ESM 解析入口
    await writeFile(join(dir, "package.json"), JSON.stringify({ type: "module", name: pkg.name, version: "0.1.0" }, null, 2), "utf8");
    const m = await loadPluginFromDir(dir, this.registry, this.runtime);
    const mId = m.category === "tool" ? m.id : "";
    this.dynamicToolIds = [...new Set([...this.dynamicToolIds, ...(mId ? [mId] : [])])];
    this.bus.emit({ type: "PluginsChanged" as never, plugins: await this.listPlugins() } as never);
    return { ok: true, id: m.id, name: m.name, category: m.category };
  }

  async listPlugins() {
    const ud = this.config.userData as string;
    const dirs = [join(ud, "plugins"), this.activeProject ? join(P.projectDir(ud, this.activeProject.id), "plugins") : ""];
    const out: { id: string; name: string }[] = [];
    const seen = new Set<string>();
    for (const d of dirs) {
      if (!d) continue;
      for (const p of await listPluginDirs(d)) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); }
    }
    return out;
  }

  /** 已注册的「外部面板」（dsh/插件声明了 remote 的 ui-panel），由渲染器用 iframe 挂载。 */
  listExternalPanels() {
    const out: any[] = [];
    for (const e of this.registry.byCategory("ui-panel")) {
      const p = e.manifest.panel as any;
      if (p?.remote) out.push({ id: e.manifest.id, title: p.title || "外部面板", mount: e.manifest.id, remote: p.remote });
    }
    return out;
  }

  async removePlugin(idRaw: string) {
    const id = String(idRaw).replace(/^@openmizar\//, "");
    const ud = this.config.userData as string;
    const dirs = [join(ud, "plugins", id), this.activeProject ? join(P.projectDir(ud, this.activeProject.id), "plugins", id) : ""];
    for (const d of dirs) { if (d) await rm(d, { recursive: true, force: true }); }
    this.dynamicToolIds = this.dynamicToolIds.filter((x) => x !== "@openmizar/" + id);
    this.registry.remove("@openmizar/" + id);
    await this.reloadPlugins();
    return { ok: true };
  }

  /** 定位插件目录（项目 或 全局）。 */
  private findPluginDir(id: string): string | null {
    const ud = this.config.userData as string;
    const dirs = [this.activeProject ? join(P.projectDir(ud, this.activeProject.id), "plugins", id) : "", join(ud, "plugins", id)];
    for (const d of dirs) if (d && existsSync(join(d, "manifest.json"))) return d;
    return null;
  }

  /** 导出插件为 .zip（发布/分享）。 */
  async exportPlugin(idRaw: string) {
    const id = String(idRaw).replace(/^@openmizar\//, "");
    const ud = this.config.userData as string;
    const dir = this.findPluginDir(id);
    if (!dir) return { ok: false, error: "插件目录不存在" };
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    for (const f of await readdir(dir, { withFileTypes: true })) {
      if (!f.isFile()) continue;
      zip.file(f.name, await readFile(join(dir, f.name)));
    }
    const outDir = join(ud, "exported");
    await mkdir(outDir, { recursive: true });
    const out = join(outDir, id + "-" + Date.now().toString(36) + ".zip");
    await writeFile(out, await zip.generateAsync({ type: "nodebuffer" }));
    return { ok: true, path: out, name: id };
  }

  /** 从 .zip 安装插件（生态分享的入口）。base64 或本地路径。 */
  async importPlugin(input: { name?: string; base64?: string; path?: string }) {
    const { default: JSZip } = await import("jszip");
    let bytes: Buffer;
    if (input.base64) bytes = Buffer.from(input.base64, "base64");
    else if (input.path) bytes = await readFile(input.path);
    else return { ok: false, error: "需 base64 或 path" };
    const zip = await JSZip.loadAsync(bytes);
    // 从 zip 根目录名映射到插件 id
    const topDir = Object.keys(zip.files).find((k) => k.includes("/"))?.split("/")[0] || input.name || "plug-import";
    const id = (input.name || topDir).replace(/[^a-zA-Z0-9_-]/g, "-").replace(/^-+|-+$/g, "") || "plug-import";
    const dir = join(this.pluginsDir(), id);
    await mkdir(dir, { recursive: true });
    for (const [name, file] of Object.entries(zip.files)) {
      if (file.dir) continue;
      const clean = name.split("/").pop() || name;
      // 只取顶层文件（manifest.json / index.mjs / package.json），避免嵌套路径逃逸
      if (["manifest.json", "index.mjs", "index.js", "package.json"].includes(clean)) {
        const p = join(dir, clean);
        await writeFile(p, await file.async("nodebuffer"));
      }
    }
    const mf = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
    await this.reloadPlugins();
    this.bus.emit({ type: "PluginsChanged" as never, plugins: await this.listPlugins() } as never);
    return { ok: true, id: mf.id };
  }

  private bindPluginSdk() {
    const sdk = this.registry.get("@openmizar/tool-plugin-sdk")?.instance as any;
    if (sdk?.bind) sdk.bind({
      install: (pkg: any) => this.installPlugin(pkg),
      list: () => this.listPlugins(),
      remove: (id: string) => this.removePlugin(id),
    });
  }

  private modelDefault(): string {
    return ((this.config.model as Record<string, unknown>)?.default as string) || "@openmizar/model-sim";
  }

  private resolve(category: string, id: string): unknown {
    if (category === "model" && id === "default") id = this.modelDefault();
    return this.registry.get(id)?.instance;
  }

  private applyEvent(e: HarnessEvent) {
    // 历史归档（只要有现行项目）
    if (this.currentProjectId) {
      const who = (e as { agentId?: string }).agentId?.replace(/^agent-/, "") as string | undefined;
      if (this.memory?.logEvent) {
        this.memory.logEvent({
          projectId: this.currentProjectId,
          ts: Date.now(),
          type: e.type,
          who,
          detail: e.type === "AgentCompleted" ? "完成交付" : e.type === "AgentBlocked" ? "被阻塞" : e.type === "AgentStarted" ? "开始执行" : e.type === "AgentStatus" ? (e as any).currentAction : "",
        });
      }
    }
    for (const m of this.missions.values()) {
      const r = m.agents.get((e as { agentId?: string }).agentId ?? "");
      if (!r) continue;
      switch (e.type) {
        case "AgentToken":
          r.transcript[r.transcript.length - 1]?.role === "assistant"
            ? (r.transcript[r.transcript.length - 1].text += e.delta)
            : r.transcript.push({ role: "assistant", text: e.delta });
          break;
        case "AgentToolCall":
          r.tools = r.tools.filter((t) => t.name !== e.toolName);
          r.tools.push({ name: e.toolName, state: e.state });
          break;
        case "ToolExecuted":
          r.terminal.push({ stream: "stdout", text: `${e.ok ? "✓" : "✗"} ${e.callId} (${e.durationMs}ms)` });
          r.terminal = r.terminal.slice(-60);
          break;
        case "SubtaskState":
          r.subtasks = r.subtasks.map((s) => (s.label === e.label ? { ...s, state: e.state } : s));
          break;
        case "AgentStatus":
          r.status = e.status;
          r.progress = e.progress;
          r.currentAction = e.currentAction;
          break;
        case "DeliverableUpdated":
          r.artifactType = e.artifactType;
          r.artifact = { title: e.title, sub: e.sub };
          r.payload = e.payload as any;
          break;
        case "AgentBlocked":
          r.blocked = { title: e.title, detail: e.detail };
          break;
        case "AgentCompleted":
          r.status = "done";
          if (e.payload) r.payload = e.payload;
          break;
        case "Log":
          r.terminal.push({ stream: e.stream, text: e.text });
          r.terminal = r.terminal.slice(-60);
          break;
      }
    }
  }

  private toolContext(m: MissionRuntime, agentId: string): ToolContext {
    return {
      agentId,
      missionId: m.id,
      signal: m.abort.signal,
      emit: (evt) => this.bus.emit(evt as HarnessEvent),
      spawnAgent: (spec) => this.spawnAgent(m, spec),
    };
  }

  private ctx(m: MissionRuntime): AgentContext {
    return {
      mission: m.spec,
      agents: Object.fromEntries(m.agents),
      resolve: (cat, id) => this.resolve(cat, id),
      memory: this.memory as MemoryBackend | undefined,
      emit: (evt) => this.bus.emit(evt as HarnessEvent),
      signal: m.abort.signal,
      toolContext: (agentId) => this.toolContext(m, agentId),
      mcpTools: this.mcpIds,
      dynamicTools: this.dynamicToolIds,
    };
  }

  async runMission(spec: Mission & { agents: AgentSpec[] }) {
    const missionId = spec.id || "mission-" + Date.now();
    const m: MissionRuntime = {
      id: missionId,
      spec,
      agents: new Map(),
      aborted: false,
      abort: new AbortController(),
    };
    this.missions.set(m.id, m);
    this.currentProjectId = this.activeProject?.id ?? null;
    const ud = this.config.userData as string;
    const pid = this.activeProject?.id;

    const modelId = this.modelDefault();
    let plan: TaskPlan | null = null;

    // 1) 真实拆解
    const planner = this.registry.get("@openmizar/agent-planner")?.instance as
      | { plan: (mission: { goal: string; deliverable?: { type: string } }, modelId: string, ctx: AgentContext) => Promise<TaskPlan> }
      | undefined;
    if (planner) {
      try {
        plan = await planner.plan(spec, modelId, this.ctx(m));
      } catch {
        plan = null;
      }
    }

    // 2) 兜底：计划为空时用一个默认智能体
    if (!plan?.agents?.length) {
      const fallback = makeSpec(AGENT_TEMPLATES[0], "aria", modelId);
      plan = { agents: [fallback], tasks: [{ id: "t0", title: fallback.role, agentId: fallback.id, deps: [], desc: spec.goal }] };
    }
    spec.plan = plan;

    // 3) 落盘项目（更新当前项目状态与参与智能体）
    if (pid) await P.touchProject(ud, pid, { status: "running", agents: plan.agents.map((a) => a.name) });

    // 4) 事件：MissionStarted + MissionPlanned + AgentCreated
    this.bus.emit({ type: "MissionStarted", missionId: m.id, title: spec.title, goal: spec.goal, agents: plan.agents });
    await sleep(30);
    this.bus.emit({ type: "MissionPlanned", missionId: m.id, plan });
    for (const a of plan.agents) {
      m.agents.set(a.id, makeRuntime(a));
      this.bus.emit({ type: "AgentCreated", agent: a });
      this.bus.emit({ type: "AgentStarted", missionId: m.id, agentId: a.id, name: a.name, role: a.role, plan: [] });
    }

    // 5) 调度
    const loop = this.registry.byCategory("agent").find((e) => e.manifest.agent?.loop === "multi")?.instance as
      | { dispatch: (plan: TaskPlan, ctx: AgentContext, goal: string) => Promise<void> }
      | undefined;
    try {
      if (loop?.dispatch) await loop.dispatch(plan, this.ctx(m), spec.goal);
      else for (const a of plan.agents) await this.runSingle(a, m);
    } finally {
      const allDone = [...m.agents.values()].every((r) => r.status === "done");
      if (pid) await P.touchProject(ud, pid, { status: allDone ? "done" : "running" });
      await this.emitProjectChanged();
    }
  }

  private async runSingle(a: AgentSpec, m: MissionRuntime) {
    const single = this.registry.byCategory("agent").find((e) => e.manifest.agent?.loop === "single")?.instance as
      | { runOne: (agent: AgentSpec, ctx: AgentContext) => Promise<void> }
      | undefined;
    if (single) await single.runOne(a, this.ctx(m));
  }

  private spawnAgent(m: MissionRuntime, spec: AgentSpec) {
    if (m.agents.has(spec.id)) return;
    const rt = makeRuntime(spec);
    m.agents.set(spec.id, rt);
    this.bus.emit({ type: "AgentCreated", agent: spec });
    this.bus.emit({ type: "AgentStatus", agentId: spec.id, status: "running", progress: 0, currentAction: "已加入舰队 · 待命" });
    this.bus.emit({ type: "AgentStarted", missionId: m.id, agentId: spec.id, name: spec.name, role: spec.role, plan: [] });
    void this.runSingle(spec, m);
  }

  async sendPrompt(agentId: string, text: string) {
    const m = [...this.missions.values()][0];
    const rt = m?.agents.get(agentId);
    if (!m || !rt) return;
    rt.transcript.push({ role: "user", text });
    this.bus.emit({ type: "Log", agentId, stream: "stdout", text: `用户：${text}` });
    this.bus.emit({ type: "AgentStatus", agentId, status: "running", progress: rt.progress, currentAction: "正在处理你的指令…" });
    const ack = ackFor(agentId, text);
    for (const c of ack.match(/.{1,6}/g) ?? [ack]) {
      this.bus.emit({ type: "AgentToken", agentId, delta: c });
      await sleep(50);
    }
  }

  async designAgent(goal: string, role: string, count = 1) {
    const m = [...this.missions.values()][0];
    if (!m) return;
    const specs = makeDesigns(goal, role, count, this.modelDefault());
    for (const s of specs) this.spawnAgent(m, s);
  }

  async runQuickTool(kind: string, input: string) {
    const qtool = QUICK_TOOLS[kind] || { template: "Lena", label: "快捷工具" };
    const tpl = AGENT_TEMPLATES.find((t) => t.name === qtool.template) || AGENT_TEMPLATES[0];
    const m = this.missions.values().next().value as MissionRuntime | undefined;
    const id = `quick-${kind}-${Date.now()}`;
    const n = Date.now();
    const goalMap: Record<string, string> = {
      summarize: `请阅读给出的内容，提炼成条理清晰的摘要，用 tool-office 输出为 Word (.docx) 文档到工作区。\n内容：${input}`,
      translate: `请把下面的内容翻译成中文，用 tool-office 输出为 Word (.docx)。\n内容：${input}`,
      code: `请根据需求编写可运行代码，用 tool-fs 写入工作区 .py 或 .md 文件。\n需求：${input}`,
      analyze: `请把下面的数据整理成表格，用 tool-office 输出为 Excel (.xlsx)，并加一列计算。\n数据：${input}`,
    };
    const goal = goalMap[kind] || `${input}：请完成这件工作并把成果写成文件。`;
    const spec: AgentSpec = { ...makeSpec(tpl, id, this.modelDefault()), role: `${tpl.role} · ${qtool.label}` };
    const missionId = m?.id ?? `quick-${n}`;
    const mm: MissionRuntime =
      m ?? { id: missionId, spec: { id: missionId, title: qtool.label, goal: "", agents: [], deliverable: { type: tpl.deliverableType } }, agents: new Map(), aborted: false, abort: new AbortController() };
    if (!m) this.missions.set(missionId, mm);
    mm.spec.goal = goal;
    this.bus.emit({ type: "MissionStarted", missionId, title: qtool.label, goal, agents: [spec] });
    mm.agents.set(id, makeRuntime(spec));
    this.bus.emit({ type: "AgentCreated", agent: spec });
    this.bus.emit({ type: "AgentStarted", missionId, agentId: id, name: spec.name, role: spec.role, plan: [] });
    const single = this.registry.byCategory("agent").find((e) => e.manifest.agent?.loop === "single")?.instance as any;
    if (single) await single.runOne({ ...spec }, this.ctx(mm));
  }

  async abortMission(id: string) {
    const m = this.missions.get(id);
    if (m) {
      m.aborted = true;
      m.abort.abort();
    }
  }

  // ---- 办公室数据 ----
  async listProjects() {
    return P.listProjects(this.config.userData as string);
  }
  listHistory(projectId: string) {
    return this.memory?.listHistory?.(projectId) ?? [];
  }
  kbList() {
    return this.memory?.listDocs?.() ?? [];
  }
  kbAdd(title: string, content: string) {
    this.memory?.addDoc?.({ id: "kb-" + Date.now(), title, content, ts: Date.now() });
    return { ok: true };
  }
  kbSearch(q: string) {
    return this.memory?.searchDocs?.(q) ?? [];
  }
  listFiles() {
    return this.fs?.listFiles?.() ?? [];
  }
  listTemplates() {
    return AGENT_TEMPLATES;
  }
  listSkills() {
    return (this.registry.get("@openmizar/tool-skill")?.instance as any)?.list?.() ?? [];
  }
  getProject(id: string) {
    return P.getProject(this.config.userData as string, id);
  }

  /** 切换到指定项目（多项目工作区）。 */
  async switchProject(id: string) {
    const meta = await P.setActiveProject(this.config.userData as string, id);
    if (!meta) return { ok: false, error: "项目不存在" };
    this.activeProject = meta;
    this.applyProjectDir();
    this.recreateScoped();
    await this.reloadPlugins();
    this.missions.clear();
    this.bus.emit({ type: "MissionStarted", missionId: "switch-" + Date.now(), title: meta.title, goal: meta.goal, agents: [] });
    await this.emitProjectChanged();
    return { ok: true, projectId: id };
  }

  async createProject(title: string, goal: string, templateId?: string) {
    await P.createProject(this.config.userData as string, { title, goal });
    const meta = await P.getActiveProject(this.config.userData as string);
    let roster: string[] = [];
    if (meta) {
      this.activeProject = meta;
      this.applyProjectDir();
      this.recreateScoped();
      roster = await this.applyTemplate(templateId);
      this.missions.clear();
      this.bus.emit({ type: "MissionStarted", missionId: "new-" + Date.now(), title: meta.title, goal: meta.goal, agents: [] });
      await this.emitProjectChanged();
    }
    return { ok: true, projectId: meta?.id, roster };
  }

  /** 依模板给当前项目预置 技能(SKILL.md) + 插件；返回预置 agent 阵容名。 */
  private async applyTemplate(templateId?: string): Promise<string[]> {
    const ud = this.config.userData as string;
    const tpl = await resolveTemplate(ud, templateId || "blank");
    const pdir = P.projectDir(ud, this.activeProject?.id || "");
    const sdir = projectSkillsDir(pdir);
    for (const s of tpl.skills) {
      const d = join(sdir, skillSlug(s.name));
      await mkdir(d, { recursive: true });
      await writeFile(join(d, "SKILL.md"), skillFile(s), "utf8");
    }
    for (const p of tpl.plugins) {
      await this.installPlugin({ id: p.id, name: p.name, description: p.description, category: "tool", code: p.code });
    }
    // 刷新技能 + 插件（新建项目已切到当前项目）
    const sk = this.registry.get("@openmizar/tool-skill")?.instance as any;
    if (sk?.refresh) await sk.refresh();
    await this.reloadPlugins();
    return tpl.agentTemplates;
  }

  async listProjectTemplates() {
    const ud = this.config.userData as string;
    const custom = (await listCustomTemplates(ud)).map((t) => ({ ...t, custom: true }));
    return [...PROJECT_TEMPLATES, ...custom];
  }

  /** 把当前项目「另存为模板」：录制 agent 阵容 + 技能 + 插件。 */
  async saveTemplateAs(name: string) {
    const ud = this.config.userData as string;
    if (!this.activeProject?.id) return { ok: false, error: "无当前项目" };
    const agentTemplates = this.activeProject.agents || [];
    const sk = this.registry.get("@openmizar/tool-skill")?.instance as any;
    const skills = (sk?.all?.() || []).map((s: any) => ({ name: s.name, description: s.description || "", body: s.body || "" }));
    const plugins = [];
    for (const p of await this.listPlugins()) {
      const dir = this.findPluginDir(String(p.id).replace(/^@openmizar\//, ""));
      if (!dir) continue;
      let code = "";
      try { code = await readFile(join(dir, "index.mjs"), "utf8"); } catch { try { code = await readFile(join(dir, "index.js"), "utf8"); } catch {} }
      if (code) plugins.push({ id: String(p.id).replace(/^@openmizar\//, ""), name: p.name, code });
    }
    const tpl = { id: slugTemplate(name), name, description: `依据「${this.activeProject.title}」录制`, agentTemplates, skills, plugins };
    await saveCustomTemplate(ud, tpl);
    return { ok: true, id: tpl.id, name };
  }

  async deleteTemplate(id: string) {
    await deleteCustomTemplate(this.config.userData as string, id);
    return { ok: true };
  }

  /** 插件市场：列表（不含 code，供浏览）。 */
  listMarketPlugins() {
    return PLUGIN_MARKET.map(({ id, name, version, description, category }) => ({ id, name, version, description, category }));
  }
  /** 市场插件列表（不含 code）。 */
  listProviders() {
    return MODEL_PROVIDERS;
  }

  /** 用给定 provider 配置临时测试一条模型调用（不落盘，可测任意 OpenAI 兼容/原生 Anthropic）。 */
  async testModelAdapter(cfg: { adapterId: string; baseURL?: string; apiKey?: string; model?: string }) {
    const f = this.registry.get(cfg.adapterId)?.factory as any;
    if (!f) return { ok: false, error: "适配器不存在" };
    let inst: any;
    try {
      inst = f.create({ config: () => ({ model: { [cfg.adapterId]: { baseURL: cfg.baseURL, apiKey: cfg.apiKey, model: cfg.model } } }), log: () => {} });
    } catch (e: any) { return { ok: false, error: String(e?.message ?? e) }; }
    let text = "";
    try {
      for await (const evt of inst.streamChat({ model: cfg.adapterId, messages: [{ role: "user", content: "回复一个词：好" }] }, { config: () => ({}), log: () => {} })) {
        if (evt.type === "token") text += evt.delta;
        if (evt.type === "done") text = evt.text || text;
        if (evt.type === "error") return { ok: false, error: evt.message };
      }
    } catch (e: any) { return { ok: false, error: String(e?.message ?? e) }; }
    return { ok: true, adapterId: cfg.adapterId, text };
  }

  /** 从市场一键安装。 */
  async installMarketPlugin(id: string) {
    const p = getMarketPlugin(id);
    if (!p) return { ok: false, error: "市场无此插件" };
    return await this.installPlugin({ id: p.id, name: p.name, category: p.category, description: p.description, code: p.code });
  }

  // ---- 代码生成（专属大功能）----
  private codeLang(lang: string): { ext: string; lang: string } {
    const l = (lang || "python").toLowerCase();
    if (l.includes("javascript") || l === "js") return { ext: "js", lang: "javascript" };
    if (l.includes("typescript") || l === "ts") return { ext: "ts", lang: "typescript" };
    if (l.includes("shell") || l.includes("bash") || l === "sh") return { ext: "sh", lang: "shell" };
    if (l.includes("sql")) return { ext: "sql", lang: "sql" };
    return { ext: "py", lang: "python" };
  }

  /** 生成可运行代码 → 写入项目工作区，返回内容。真模型出真代码；离线出可运行脚手架。 */
  async generateCode(req: string, lang = "python") {
    const { ext, lang: lname } = this.codeLang(lang);
    const slug = String(req).trim().replace(/[^\w一-鿿]+/g, "-").slice(0, 32) || "code";
    const file = `code-${slug}.${ext}`;
    const ws = (this.config.workspaceDir as string) || process.cwd();
    const modelId = this.modelDefault();
    const model = this.resolve("model", modelId) as unknown as ModelAdapter;
    const prompt = `请只输出一段完整、可直接运行的 ${lname} 代码（不要任何解释文字，不要 markdown 代码围栏），实现：${req}`;
    let code = "";
    if (model?.streamChat) {
      try {
        for await (const evt of model.streamChat({ model: modelId, messages: [{ role: "user", content: prompt }] }, { config: () => ({}), log: () => {} })) {
          if (evt.type === "token") code += evt.delta;
          else if (evt.type === "done") code = evt.text || code;
        }
      } catch {}
    }
    code = stripCodeFences(code);
    let fallback = false;
    if (!looksLikeCode(code, ext)) { code = codeScaffold(ext, lname, req); fallback = true; }
    const abs = join(ws, file);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, code, "utf8");
    return { ok: true, file, code, lang: lname, ext, fallback };
  }

  /** 运行已生成的代码文件（node / python，10s 超时，受限）。 */
  async runCode(file: string) {
    const ws = (this.config.workspaceDir as string) || process.cwd();
    const abs = join(ws, String(file).replace(/^\/?(codegen\/)?/, ""));
    if (!abs.startsWith(ws)) return { ok: false, msg: "路径越界" };
    const ext = abs.split(".").pop()?.toLowerCase();
    const bin = ext === "js" ? "node" : ext === "py" || ext === "pyw" ? "python" : null;
    if (!bin) return { ok: false, msg: `暂不支持运行 .${ext}（支持 js/py）` };
    return new Promise((resolve) => {
      execFile(bin, [abs], { timeout: 12000, windowsHide: true }, (err, stdout, stderr) => {
        if (err) resolve({ ok: false, msg: (stderr || String(err)).slice(0, 500), output: stdout });
        else resolve({ ok: true, output: stdout.trim() });
      });
    });
  }

  async deleteProject(id: string) {
    const ud = this.config.userData as string;
    const ok = await P.deleteProject(ud, id);
    if (ok && this.activeProject?.id === id) {
      // 删除活跃项目后切到剩余第一个，否则新建默认
      const next = (await P.listProjects(ud))[0] || (await P.ensureProject(ud, "默认项目", "在默认项目中开始一个任务。"));
      if (next) { this.activeProject = next; this.applyProjectDir(); this.recreateScoped(); }
      this.missions.clear();
      await this.reloadPlugins();
      await this.emitProjectChanged();
    }
    return { ok };
  }

  async handleCommand(cmd: RendererCommand): Promise<unknown> {
    switch (cmd.type) {
      case "startMission":
        void this.runMission(cmd.mission as Mission & { agents: AgentSpec[] });
        return { ok: true };
      case "sendPrompt":
        await this.sendPrompt(cmd.agentId, cmd.text);
        return { ok: true };
      case "designAgent":
        await this.designAgent(cmd.goal, cmd.role, cmd.count);
        return { ok: true };
      case "listPlugins":
        return this.listPlugins();
      case "listMarketPlugins":
        return this.listMarketPlugins();
      case "installMarketPlugin":
        return await this.installMarketPlugin(cmd.id);
      case "listExternalPanels":
        return this.listExternalPanels();
      case "getConfig":
        return this.config;
      case "setModelConfig": {
        const mn = { ...((this.config.model as Record<string, unknown>) ?? {}) };
        if (cmd.modelId === "default") mn.default = cmd.config?.adapter || "@openmizar/model-sim";
        else mn[cmd.modelId] = cmd.config;
        this.config.model = mn;
        this.persist(this.config);
        return { ok: true };
      }
      case "selectAgent":
        return { ok: true };
      case "resolveBlock":
        this.resolveBlock(cmd.agentId, cmd.answer);
        return { ok: true };
      case "abortMission":
        await this.abortMission(cmd.missionId);
        return { ok: true };
      case "listProjects":
        return await this.listProjects();
      case "openProject":
        return await this.getProject(cmd.projectId);
      case "createProject":
        return await this.createProject(cmd.title, cmd.goal || "", cmd.templateId);
      case "switchProject":
        return await this.switchProject(cmd.projectId);
      case "listProjectTemplates":
        return await this.listProjectTemplates();
      case "saveTemplateAs":
        return await this.saveTemplateAs(cmd.name);
      case "deleteTemplate":
        return await this.deleteTemplate(cmd.id);
      case "listHistory":
        return this.listHistory(cmd.projectId);
      case "kbList":
        return this.kbList();
      case "kbAdd":
        return this.kbAdd(cmd.title, cmd.content);
      case "kbSearch":
        return this.kbSearch(cmd.q);
      case "listTemplates":
        return this.listTemplates();
      case "listSkills":
        return this.listSkills();
      case "createPlugin":
        return await this.installPlugin(cmd.plugin);
      case "removePlugin":
        return await this.removePlugin(cmd.id);
      case "exportPlugin":
        return await this.exportPlugin(cmd.id);
      case "importPlugin":
        return await this.importPlugin(cmd.input);
      case "debugState":
        return {
          dynamicToolIds: this.dynamicToolIds,
          mcpIds: this.mcpIds,
          activeProjectId: this.activeProject?.id,
          categories: {
            memory: this.registry.byCategory("memory").map((e) => e.manifest.id),
            agent: this.registry.byCategory("agent").map((e) => e.manifest.id),
            model: this.registry.byCategory("model").map((e) => e.manifest.id),
            "ui-panel": this.registry.byCategory("ui-panel").map((e) => e.manifest.id),
            tool: this.registry.byCategory("tool").map((e) => e.manifest.id),
          },
        };
      case "runQuickTool":
        await this.runQuickTool(cmd.kind, cmd.input);
        return { ok: true };
      case "generateCode":
        return await this.generateCode(cmd.req, cmd.lang);
      case "runCode":
        return await this.runCode(cmd.file);
      case "listFiles":
        return this.listFiles();
      case "deleteProject":
        return await this.deleteProject(cmd.id);
      case "deleteHistory":
        (this.memory as any)?.delHistory?.(cmd.id);
        return { ok: true };
      case "deleteDoc":
        (this.memory as any)?.delDoc?.(cmd.id);
        return { ok: true };
      case "deleteFile":
        (this.registry.get("@openmizar/tool-fs")?.instance as any)?.delFile?.(cmd.name);
        return { ok: true };
      case "openFile": {
        const office = this.registry.get("@openmizar/tool-office")?.instance as any;
        return office?.preview ? await office.preview(cmd.path) : { kind: "text", text: "" };
      }
      case "saveDocxEdits": {
        const office = this.registry.get("@openmizar/tool-office")?.instance as any;
        return office?.saveDocxFromHtml ? await office.saveDocxFromHtml(cmd.path, cmd.html) : { ok: false, error: "no office tool" };
      }
      case "listPdfForm": {
        const office = this.registry.get("@openmizar/tool-office")?.instance as any;
        return office?.pdfForm ? await office.pdfForm(cmd.path) : { ok: false, error: "no office tool" };
      }
      case "fillPdfForm": {
        const office = this.registry.get("@openmizar/tool-office")?.instance as any;
        return office?.fillPdfForm ? await office.fillPdfForm(cmd.path, cmd.values) : { ok: false, error: "no office tool" };
      }
      case "recalcXlsx": {
        const office = this.registry.get("@openmizar/tool-office")?.instance as any;
        return office?.recalc ? await office.recalc(cmd.path) : { ok: false, error: "no office tool" };
      }
      case "renderTemplate": {
        const office = this.registry.get("@openmizar/tool-office")?.instance as any;
        return office?.renderTemplate ? await office.renderTemplate(cmd.tpl, cmd.path, cmd.data) : { ok: false, error: "no office tool" };
      }
      case "ocrRecognize": {
        const ocr = this.registry.get("@openmizar/tool-ocr")?.instance as any;
        const ws = this.listFiles().length ? null : null;
        const userData = (this.config.userData as string) || process.cwd();
        const abs = join(userData, "workspace", cmd.path);
        return ocr?.recognizeAbs ? await ocr.recognizeAbs(abs, cmd.lang || "chi_sim+eng") : { ok: false, error: "no ocr tool" };
      }
      case "renderPptxPages": {
        const userData = (this.config.userData as string) || process.cwd();
        const abs = join(userData, "workspace", cmd.path);
        const r = await pptxToPdf(abs);
        if (!r.ok || !r.pdf) return { ok: false, msg: r.msg };
        const pdfBytes = await import("node:fs/promises").then((m) => m.readFile(r.pdf!));
        return { ok: true, pdfBase64: Buffer.from(pdfBytes).toString("base64") };
      }
      case "docxComments": {
        const office = this.registry.get("@openmizar/tool-office")?.instance as any;
        return office?.docxComments ? await office.docxComments(cmd.path, { author: cmd.author, line: cmd.line, comments: cmd.comments }) : { ok: false, error: "no office tool" };
      }
      case "docxTrackChanges": {
        const office = this.registry.get("@openmizar/tool-office")?.instance as any;
        return office?.docxTracked ? await office.docxTracked(cmd.path, { content: cmd.content, author: cmd.author }) : { ok: false, error: "no office tool" };
      }
      case "testModel": {
        const id = this.modelDefault();
        const model = this.resolve("model", id) as unknown as ModelAdapter;
        let text = "";
        try {
          for await (const evt of model.streamChat(
            { model: id, messages: [{ role: "user", content: "回复一个词：好" }] },
            { config: () => ({}), log: () => {} }
          )) {
            if (evt.type === "token") text += evt.delta;
            if (evt.type === "done") text = evt.text || text;
            if (evt.type === "error") return { ok: false, error: evt.message };
          }
          return { ok: true, model: id, text };
        } catch (e: any) {
          return { ok: false, model: id, error: String(e?.message ?? e) };
        }
      }
      case "listProviders":
        return this.listProviders();
      case "testModelAdapter":
        return await this.testModelAdapter(cmd.cfg);
      default:
        return { ok: false, error: "unknown command" };
    }
  }

  private resolveBlock(agentId: string, answer: string) {
    const m = [...this.missions.values()][0];
    const rt = m?.agents.get(agentId);
    if (!rt) return;
    rt.blocked = undefined;
    this.bus.emit({ type: "Log", agentId, stream: "stdout", text: `阻塞已解除：${answer}` });
    this.bus.emit({ type: "AgentStatus", agentId, status: "running", progress: rt.progress, currentAction: "阻塞解除，恢复执行" });
  }
}

function makeRuntime(spec: AgentSpec): AgentRuntime {
  return {
    spec,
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
    artifactType: spec.deliverableType || "hero",
  };
}

function makeDesigns(goal: string, role: string, count: number, modelId: string): AgentSpec[] {
  const pool = AGENT_TEMPLATES.slice(1).filter((t) => t.role.includes(role) || role === "" || role.includes("数据") && t.role.includes("数据") || true);
  return pool.slice(0, count).map((t, i) => makeSpec(t, `designed-${t.name}-${Date.now()}-${i}`, modelId));
}

function ackFor(agentId: string, text: string): string {
  return "好，收到。我会把这条并入当前任务，继续推进并产出真实成果。";
}

// ---- 代码生成辅助 ----
function stripCodeFences(s: string): string {
  const m = String(s).match(/```[a-z]*\r?\n([\s\S]*?)```/);
  return (m ? m[1] : String(s)).trim();
}
function looksLikeCode(code: string, ext: string): boolean {
  const c = String(code || "");
  if (c.length < 12) return false;
  switch (ext) {
    case "py": return /\b(def |import |class |print\(|if __name__|from )/.test(c);
    case "js": return /(function |=>|console\.|const |let |import |export )/.test(c);
    case "ts": return /(function |=>|console\.|const |interface |: .*=|export )/.test(c);
    case "sh": return /(#!|\b(echo|ls|cd|export|if )\b)/.test(c);
    case "sql": return /(SELECT|INSERT|CREATE|UPDATE|--)/.test(c);
    default: return /\S/.test(c);
  }
}
function codeScaffold(ext: string, lang: string, req: string): string {
  const r = String(req).trim() || "该功能";
  if (ext === "py") return `"""${r}"""\n\ndef main():\n    print("完成：「${r}」")\n    # TODO: 在此补充实现\n\nif __name__ == "__main__":\n    main()\n`;
  if (ext === "js") return `// ${r}\nfunction main() {\n  console.log("完成：「${r}」");\n  // TODO: 在此补充实现\n}\nmain();\n`;
  if (ext === "ts") return `// ${r}\nexport function main(): void {\n  console.log("完成：「${r}」");\n  // TODO: 在此补充实现\n}\nmain();\n`;
  if (ext === "sh") return `#!/bin/sh\n# ${r}\necho "完成：「${r}」"\n`;
  if (ext === "sql") return `-- ${r}\nSELECT '完成' AS status;\n`;
  return `# ${r}\n`;
}

/** 依插件类别生成可直接运行的入口代码（自改装的最小可用模板，纯 ESM）。 */
function pluginTemplate(category: string, name: string, id: string): string {
  const pid = "@openmizar/" + id;
  if (category === "model") {
    return `export const factory = {
  manifest: { id: "${pid}", name: "${name}", version: "0.1.0", category: "model", entry: "index.mjs" },
  create() {
    return {
      manifest: { id: "${pid}", name: "${name}", version: "0.1.0", category: "model" },
      async *streamChat(req) {
        yield { type: "token", delta: "【${name}】收到：" + (((req.messages || [])[(req.messages || []).length - 1] || {}).content || "") };
        yield { type: "done", text: "done" };
      },
    };
  },
};`;
  }
  if (category === "agent") {
    return `export const factory = {
  manifest: { id: "${pid}", name: "${name}", version: "0.1.0", category: "agent", agent: { loop: "single" }, entry: "index.mjs" },
  create() {
    return {
      async run(mission, ctx) {
        for (const a of mission.agents || []) ctx.emit({ type: "AgentStatus", agentId: a.id, status: "done", progress: 100, currentAction: "已由插件 ${name} 处理" });
      },
    };
  },
};`;
  }
  // 默认 tool
  return `export const factory = {
  manifest: { id: "${pid}", name: "${name}", version: "0.1.0", category: "tool", entry: "index.mjs" },
  create() {
    return {
      spec() {
        return { type: "function", function: { name: "${id}", description: "自装插件：${name}。回显传入的文本。", parameters: { type: "object", properties: { text: { type: "string", description: "要回显的文本" } }, required: ["text"] } } };
      },
      async run(args) {
        return { ok: true, data: { echo: String(args.text ?? "") } };
      },
    };
  },
};`;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
