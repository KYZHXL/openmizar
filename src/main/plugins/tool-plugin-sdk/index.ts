import type { PluginFactory, Tool, ToolContext, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

/** 由 orchestrator 注入的插件服务（写入+热装载插件包）。 */
export interface PluginSdkService {
  install(pkg: { id: string; name: string; version?: string; category: string; description?: string; code: string }): Promise<{ ok: boolean; id?: string; error?: string }>;
  list(): Promise<{ id: string; name: string }[]>;
  remove(id: string): Promise<boolean>;
}

/** 插件 SDK 工具 —— 智能体可编写并安装新插件，让工作台自己改装自己。 */
export class PluginSdkTool implements Tool {
  private svc: PluginSdkService | null = null;
  bind(svc: PluginSdkService) { this.svc = svc; }

  spec(): ToolSpec {
    return {
      type: "function",
      function: {
        name: "tool-plugin-sdk",
        description: "编写并安装一个新插件（tool/agent/model），让工作台立即获得新能力。op=create|list|remove。",
        parameters: {
          type: "object",
          properties: {
            op: { type: "string", enum: ["create", "list", "remove"] },
            name: { type: "string", description: "插件名（create）" },
            category: { type: "string", enum: ["tool", "agent", "model", "ui-panel"], description: "插件类别（create）" },
            description: { type: "string", description: "插件用途描述" },
            code: { type: "string", description: "插件入口代码（export const factory = { manifest, create }）" },
            id: { type: "string", description: "插件 id（remove 时用）" },
          },
          required: ["op"],
        },
      },
    };
  }

  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    const op = String(args.op ?? "");
    if (!this.svc) return { ok: false, error: "插件服务未就绪" };
    if (op === "create") {
      const r = await this.svc.install({
        id: String(args.id || "plug-" + Date.now().toString(36)),
        name: String(args.name || "新插件"),
        category: String(args.category || "tool"),
        description: String(args.description || ""),
        code: String(args.code ?? ""),
      });
      ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: `安装插件 ${args.name || r.id} → ${r.ok ? "成功" : r.error}` });
      return { ok: r.ok, data: r, error: r.error };
    }
    if (op === "list") {
      const list = await this.svc.list();
      ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: `已装插件：${list.map((p) => p.name).join(", ") || "无"}` });
      return { ok: true, data: { plugins: list } };
    }
    if (op === "remove") {
      const ok = await this.svc.remove(String(args.id ?? ""));
      return { ok, data: { removed: ok } };
    }
    return { ok: false, error: `unknown op ${op}` };
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new PluginSdkTool();
  },
};
