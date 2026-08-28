import type { AgentContext, AgentSpec, PluginFactory } from "../../../shared/contracts.js";
import { runAgentTask } from "../../run-task.js";
import manifest from "./manifest.json";

/**
 * 通用单智能体 AgentLoop —— 复用共享任务循环（真实机制：模型→工具→记忆→交付）。
 */
export class SingleAgentLoop {
  async run(mission: { agents: AgentSpec[] }, ctx: AgentContext) {
    for (const spec of mission.agents) {
      await runAgentTask(spec, ctx);
    }
  }

  async runOne(spec: AgentSpec, ctx: AgentContext) {
    await runAgentTask(spec, ctx);
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new SingleAgentLoop();
  },
};
