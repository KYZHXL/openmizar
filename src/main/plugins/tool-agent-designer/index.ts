import type { AgentSpec, PluginFactory, Tool, ToolContext, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

const PALETTE = ["#34c9a1", "#c08bff", "#3ec8e0", "#f2a93b"];
const NAMES = ["Chen", "Lena", "Noah", "Sana"];
const ROLES = [
  "数据 · 实时看板",
  "文档 · 接入指南",
  "测试 · 端到端",
  "发布 · 交付流水线",
];

/**
 * ⭐ 智能体设计插件 —— 主控可调用它自行设计/生成子智能体。
 * 产出一批 AgentSpec，并通过 ctx.spawnAgent 让 orchestrator 即时扩编舰队。
 */
export class AgentDesignerTool implements Tool {
  spec(): ToolSpec {
    return {
      type: "function",
      function: {
        name: "tool-agent-designer",
        description: "设计并生成一组子智能体（产 AgentSpec，扩编舰队）。由主控自主调用。",
        parameters: {
          type: "object",
          properties: {
            goal: { type: "string", description: "这批子智能体共同要完成的目标" },
            role: { type: "string", description: "希望扮演的角色（如 数据/文档/测试）" },
            count: { type: "number", description: "生成几个子智能体（1-4）" },
          },
          required: ["goal"],
        },
      },
    };
  }

  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    const goal = String(args.goal ?? "未知目标");
    const role = String(args.role ?? "");
    const count = Math.max(1, Math.min(4, Number(args.count ?? 2) || 2));
    const specs: AgentSpec[] = [];

    for (let i = 0; i < count; i++) {
      const name = NAMES[i % NAMES.length];
      const spec: AgentSpec = {
        id: `designed-${name}-${Date.now()}-${i}`,
        name,
        // 多个子智能体时各司其职；单个时用调用者指定的角色
        role: count > 1 ? ROLES[i % ROLES.length] : role,
        color: PALETTE[i % PALETTE.length],
        model: "default",
        tools: ["@openmizar/tool-write", "@openmizar/tool-read"],
      };
      specs.push(spec);
      // 让主控真正扩编舰队
      if (ctx.spawnAgent) ctx.spawnAgent(spec);
    }

    ctx.emit({
      type: "Log",
      agentId: ctx.agentId,
      stream: "stdout",
      text: `主控设计了 ${specs.length} 个子智能体（${specs.map((s) => s.name).join(", ")}）→ 已加入舰队`,
    });
    return { ok: true, data: { goal, specs: specs.map((s) => ({ id: s.id, name: s.name, role: s.role })) } };
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new AgentDesignerTool();
  },
};
