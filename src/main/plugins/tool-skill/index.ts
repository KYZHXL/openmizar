import type { PluginFactory, Tool, ToolContext, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import { loadSkills, SkillMeta } from "../../skills.js";
import manifest from "./manifest.json";

/** 技能工具 —— 把业界通用 Agent Skills（SKILL.md）当作可写进 prompt 的「规程」供智能体取用。 */
export class SkillTool implements Tool {
  private skills: SkillMeta[] = [];
  constructor(private userData: string, private projectDir: string) {}
  async refresh() {
    this.skills = await loadSkills(this.userData, this.projectDir);
  }
  list() {
    return this.skills.map((s) => ({ name: s.name, description: s.description, preview: (s.body || "").slice(0, 220) }));
  }
  /** 完整技能（含 body），供模板录制等使用。 */
  all() {
    return this.skills.map((s) => ({ name: s.name, description: s.description, body: s.body }));
  }

  spec(): ToolSpec {
    const available = this.skills.length
      ? this.skills.map((s) => `${s.name}（${s.description?.slice(0, 40) || "无描述"}）`).join("；")
      : "（暂无，可装载 SKILL.md 技能）";
    return {
      type: "function",
      function: {
        name: "tool-skill",
        description: `读取一个技能的详细规程（instructions），按它执行。已装技能：${available}`,
        parameters: {
          type: "object",
          properties: { name: { type: "string", description: "技能名" } },
          required: ["name"],
        },
      },
    };
  }

  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    const name = String(args.name ?? "");
    const skill = this.skills.find((s) => s.name === name);
    if (!skill) {
      ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stderr", text: `skill 不存在：${name}（可用：${this.skills.map((s) => s.name).join(", ")}）` });
      return { ok: false, error: `skill not found: ${name}` };
    }
    ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: `调用技能：${skill.name}` });
    return { ok: true, data: { name: skill.name, description: skill.description, instructions: skill.body } };
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create(ctx) {
    const cfg = ctx.config() || {};
    const userData = (cfg["userData"] as string) || process.cwd();
    const projectDir = (cfg["projectDir"] as string) || userData;
    const t = new SkillTool(userData, projectDir);
    void t.refresh();
    return t;
  },
};
