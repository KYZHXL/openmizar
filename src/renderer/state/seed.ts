// OpenMizar · 渲染层种子：默认任务 + 状态语义
export const statusColor = {
  running: "var(--signal)",
  queued: "var(--amber)",
  blocked: "var(--rose)",
  done: "var(--teal)",
  idle: "var(--text-ghost)",
};

export const statusLabel = {
  running: "运行中",
  queued: "排队",
  blocked: "阻塞",
  done: "已完成",
  idle: "待命",
};

/** 主控默认任务：Aria 设计并推进一个交付。 */
export const DEFAULT_MISSION = {
  title: "Agent 工作台 v1.0 并行交付",
  goal: "搭建产品官网首屏，并由主控自行设计子智能体并行推进数据看板与接入文档。",
  deliverable: { type: "hero", spec: { title: "Agent 工作台" } },
  agents: [
    {
      id: "front",
      name: "Aria",
      role: "前端 · 产品官网",
      color: "#4c8dff",
      model: "default",
      tools: ["@openmizar/tool-write", "@openmizar/tool-shell", "@openmizar/tool-agent-designer"],
    },
  ],
};
