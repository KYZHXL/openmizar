import type { AgentContext, ModelAdapter, PluginFactory, TaskPlan } from "../../../shared/contracts.js";
import { heuristicPlan, modelPlan } from "../../templates.js";
import manifest from "./manifest.json";

/**
 * 任务拆解（planner）插件 —— 把目标拆成结构化计划（agents + tasks）。
 * 真模型：提示 LLM 输出 JSON 计划；仿真：规则化启发式。失败回退启发式。
 */
export class Planner {
  async plan(mission: { goal: string; deliverable?: { type: string } }, modelId: string, ctx: AgentContext): Promise<TaskPlan> {
    const deliverableType = mission.deliverable?.type ?? "hero";
    const log = (t: string) => ctx.emit({ type: "Log", agentId: "planner", stream: "stderr", text: t });

    // 仿真模型走规则化拆解（同一套真实机制）
    if (modelId === "@openmizar/model-sim") {
      return heuristicPlan(mission.goal, deliverableType, modelId);
    }

    const model = ctx.resolve("model", modelId) as unknown as ModelAdapter;
    if (model?.streamChat) {
      const real = await modelPlan(model, mission.goal, deliverableType, modelId, log);
      if (real) return real;
      log("模型拆解失败，回退规则化拆解");
    }
    return heuristicPlan(mission.goal, deliverableType, modelId);
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new Planner();
  },
};
