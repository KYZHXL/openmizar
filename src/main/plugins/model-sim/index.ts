import type { ChatRequest, ModelEvent, PluginFactory } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

/**
 * 离线仿真模型 —— 不再是硬编码序列，而是按「真实规则」响应：
 * 读取 system prompt(角色) + user(目标) + 可用工具 + 已产生结果数，返回真实的 tool_call/文本，
 * 使 agent 机制（拆解→调度→工具→记忆→交付）在无 key 时也能端到端跑通。
 */
export class SimModel {
  async *streamChat(req: ChatRequest): AsyncGenerator<ModelEvent> {
    const available = (req.tools ?? []).map((t) => t.function.name);
    const turn = req.messages.filter((m) => m.role === "tool").length;
    const role = extractRole(req.messages[0]?.content || "");
    const goal = req.messages.find((m) => m.role === "user")?.content || "工作台任务";

    const SYSTEM = {
      office: "tool-office",
      fs: "tool-fs",
      write: "tool-write",
      shell: "tool-shell",
      knowledge: "tool-knowledge",
    };
    const has = (k: keyof typeof SYSTEM) => available.includes(SYSTEM[k]);

    for (const tok of narrate(turn)) {
      await sleep(60);
      yield tok;
    }

    if (turn === 0) {
      // 首个回合：优先产出真实办公件（sim 模拟 LLM 选择写 office 工具）
      if (has("office")) {
        const kind = /xlsx|excel|表格|表单/.test(goal) ? "xlsx" : /pptx|ppt|演示/.test(goal) ? "pptx" : "docx";
        let args: Record<string, unknown>;
        if (kind === "xlsx") args = { op: "create", kind: "xlsx", path: `${slug(role)}.xlsx`, sheetName: "数据", header: ["项目", "数值"], rows: [[goal.slice(0, 24), 100], ["合计", 100]] };
        else if (kind === "pptx") args = { op: "create", kind: "pptx", path: `${slug(role)}.pptx`, slides: [{ title: role, bullets: [goal.slice(0, 30)] }] };
        else args = { op: "create", kind: "docx", path: `${slug(role)}.docx`, content: buildContent(role, goal) };
        yield { type: "tool_call", call: { id: "c_off0", name: SYSTEM.office, args } };
        return;
      }
      if (has("fs")) {
        yield { type: "tool_call", call: { id: "c_fs0", name: SYSTEM.fs, args: { op: "write", path: `${slug(role)}-deliverable.md`, content: buildContent(role, goal) } } };
        return;
      }
      if (has("write")) {
        yield { type: "tool_call", call: { id: "c_w0", name: SYSTEM.write, args: { path: "deliverable.txt", content: buildContent(role, goal) } } };
        return;
      }
      yield { type: "done", text: `（${role}）已完成交付。` };
      return;
    }

    if (turn === 1) {
      if (has("shell")) {
        yield { type: "tool_call", call: { id: "c_sh", name: SYSTEM.shell, args: { cmd: "node --version" } } };
        return;
      }
      if (has("knowledge")) {
        yield { type: "tool_call", call: { id: "c_kb", name: SYSTEM.knowledge, args: { q: goal } } };
        return;
      }
    }

    yield { type: "done", text: `（${role}）围绕「${goal}」完成本轮工作，成果已写入工作区。`, usage: { tokens: 800 } };
  }
}

function* narrate(turn: number): Generator<ModelEvent> {
  const list = ["我领到了任务，", "正在调用工具并撰写真实内容，", "把成果落到工作区……"];
  const start = turn % list.length;
  yield { type: "token", delta: list[start] };
}

function extractRole(system: string): string {
  const m = system.match(/你是\s*([^，。]+?)，/);
  return m ? m[1] : "智能体";
}

function slug(s: string): string {
  return s.replace(/[^\w一-龥]+/g, "-").slice(0, 24) || "deliverable";
}

function buildContent(role: string, goal: string): string {
  return `# ${role} · 交付\n\n> 目标：${goal}\n\n## 摘要\n\n本 ${role} 已完成「${goal}」的相关工作，产出如下。\n\n## 要点\n\n- 已拆解任务并按序执行\n- 调用真实工具产生内容\n- 落盘到工作区\n\n## 下一步\n\n- 汇总到主控\n- 供编排/审查使用\n`;
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new SimModel();
  },
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
