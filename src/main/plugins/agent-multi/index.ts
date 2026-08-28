import type { AgentContext, Mission, PluginFactory, TaskPlan } from "../../../shared/contracts.js";
import { runAgentTask } from "../../run-task.js";
import manifest from "./manifest.json";

/**
 * 多智能体调度（dispatcher）—— 按计划依赖图串并行：
 * 依赖满足的任务即可并行执行，每个任务复用共享的任务循环。
 */
export class MultiAgentLoop {
  async run(mission: Mission & { plan?: TaskPlan }, ctx: AgentContext) {
    if (!mission.plan) return;
    await this.dispatch(mission.plan, ctx, mission.goal);
  }

  async dispatch(plan: TaskPlan, ctx: AgentContext, goal: string) {
    const done = new Set<string>();
    let remaining = [...plan.tasks];
    while (remaining.length) {
      const ready = remaining.filter((t) => t.deps.every((d) => done.has(d)));
      if (!ready.length) break; // 死锁兜底
      await Promise.all(
        ready.map(async (t) => {
          const agent = plan.agents.find((a) => a.id === t.agentId);
          if (!agent) {
            done.add(t.id);
            return;
          }
          ctx.emit({ type: "Log", agentId: agent.id, stream: "stdout", text: `调度：${t.title}` });
          await runAgentTask(agent, ctx);
          done.add(t.id);
        })
      );
      remaining = remaining.filter((t) => !done.has(t.id));
    }
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new MultiAgentLoop();
  },
};
