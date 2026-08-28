// 共享：智能体模板 + 任务拆解（真实机制，模型可换）
import type { AgentSpec, ModelAdapter, Task, TaskPlan } from "../shared/contracts.js";

export interface AgentTemplate {
  name: string;
  role: string;
  color: string;
  deliverableType: string;
  tools: string[];
  desc: string;
}

export const AGENT_TEMPLATES: AgentTemplate[] = [
  { name: "Aria",  role: "前端 · 产品官网", color: "#4c8dff", deliverableType: "hero",  tools: ["@openmizar/tool-write", "@openmizar/tool-shell", "@openmizar/tool-fs", "@openmizar/tool-office"], desc: "官网/产品首屏" },
  { name: "Chen",  role: "数据 · 实时看板", color: "#34c9a1", deliverableType: "board", tools: ["@openmizar/tool-write", "@openmizar/tool-read", "@openmizar/tool-fs", "@openmizar/tool-office"], desc: "看板/数据洞察" },
  { name: "Lena",  role: "文档 · 接入指南", color: "#c08bff", deliverableType: "doc",   tools: ["@openmizar/tool-write", "@openmizar/tool-read", "@openmizar/tool-fs", "@openmizar/tool-office", "@openmizar/tool-knowledge"], desc: "文档/报告" },
  { name: "Noah",  role: "测试 · 端到端",   color: "#f2a93b", deliverableType: "tests", tools: ["@openmizar/tool-write", "@openmizar/tool-shell", "@openmizar/tool-fs", "@openmizar/tool-office"], desc: "测试/校验" },
  { name: "Sana",  role: "发布 · 交付流水线", color: "#9aa4bd", deliverableType: "deploy", tools: ["@openmizar/tool-write", "@openmizar/tool-shell", "@openmizar/tool-fs", "@openmizar/tool-office"], desc: "发布/部署" },
];

export const TEMPLATE_FALLBACK = AGENT_TEMPLATES[0];

export function makeSpec(t: AgentTemplate, id: string, model: string): AgentSpec {
  return {
    id,
    name: t.name,
    role: t.role,
    color: t.color,
    model,
    tools: t.tools,
    template: t.name,
    deliverableType: t.deliverableType,
  };
}

/** 规则化拆解：依据目标/交付类型挑出专家 agents + 独立并行任务图。 */
export function heuristicPlan(goal: string, deliverableType: string, model: string): TaskPlan {
  const want = (kws: string[]) => kws.some((k) => goal.includes(k));
  const chosen: AgentTemplate[] = [];

  if (deliverableType === "hero" || want(["官网", "产品", "首页", "网站"])) chosen.push(AGENT_TEMPLATES[0]);
  if (want(["数据", "看板", "统计", "指标"])) chosen.push(AGENT_TEMPLATES[1]);
  if (want(["文档", "报告", "指南", "说明"])) chosen.push(AGENT_TEMPLATES[2]);
  if (want(["测试", "校验", "用例"])) chosen.push(AGENT_TEMPLATES[3]);
  if (want(["发布", "部署", "交付"])) chosen.push(AGENT_TEMPLATES[4]);

  if (!chosen.length) chosen.push(TEMPLATE_FALLBACK);

  const agents: AgentSpec[] = chosen.map((t, i) => makeSpec(t, t.name.toLowerCase(), model));
  const tasks: Task[] = agents.map((a, i) => ({
    id: `task-${a.id}-${i}`,
    title: a.role,
    agentId: a.id,
    deps: [],
    desc: `围绕「${goal}」完成「${a.role}」部分并交付 ${a.deliverableType} 成品。`,
  }));
  return { agents, tasks };
}

/** 从模型返回文本中解析 JSON 计划；失败返回 null。 */
export function parsePlan(text: string): TaskPlan | null {
  // 剥离 ```json ``` 围栏
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = m ? m[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(candidate.slice(start, end + 1));
    if (!obj.agents || !obj.tasks) return null;
    return obj as TaskPlan;
  } catch {
    return null;
  }
}

/** 真模型拆解：提示 LLM 产出 JSON 计划。 */
export async function modelPlan(
  model: ModelAdapter,
  goal: string,
  deliverableType: string,
  modelId: string,
  log: (t: string) => void
): Promise<TaskPlan | null> {
  const tpl = AGENT_TEMPLATES.map((t) => `${t.name}=${t.role}(${t.deliverableType})`).join(", ");
  const prompt = [
    "你是 OpenMizar 的任务编排器。把目标拆成若干子任务，指派给下列专家之一：" + tpl + "。",
    "只输出 JSON（不要解释）：",
    '{"agents":[{"id":"a1","name":"<专家名>","role":"<角色>","tools":["@openmizar/tool-write","@openmizar/tool-fs", "@openmizar/tool-office"]}],',
    '"tasks":[{"id":"t1","title":"<任务>","agentId":"a1","deps":[],"desc":"<说明>"}]}',
    "agents.id 用 a1/a2…；tasks.agentId 引用对应 agents.id；尽量并行（deps 为空）。交付类型参考：hero/board/doc/tests/deploy。",
    `目标：${goal}`,
  ].join("\n");

  let text = "";
  try {
    for await (const evt of model.streamChat(
      { model: modelId, messages: [{ role: "user", content: prompt }] },
      { config: () => ({}), log: () => {} }
    )) {
      if (evt.type === "token") text += evt.delta;
      if (evt.type === "done") text = evt.text || text;
      if (evt.type === "error") log(`planner error: ${evt.message}`);
    }
  } catch {
    return null;
  }
  const plan = parsePlan(text);
  if (!plan) return null;

  // 归一化：角色/成品类型/颜色/工具 依模板匹配
  for (const a of plan.agents) {
    const match = AGENT_TEMPLATES.find((t) => a.role.includes(t.role.split(" · ")[0]) || a.name === t.name);
    const t = match || TEMPLATE_FALLBACK;
    a.model = modelId;
    a.color = a.color || t.color;
    a.tools = a.tools?.length ? a.tools : t.tools;
    a.template = t.name;
    a.deliverableType = a.deliverableType || t.deliverableType;
    a.role = a.role || t.role;
  }
  return plan;
}
