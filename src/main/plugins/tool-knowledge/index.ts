import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PluginFactory, Tool, ToolContext, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

interface Doc {
  id: string;
  title: string;
  content: string;
  ts: number;
}

/** 知识库检索工具 —— 智能体可搜索用户维护的知识库文档（读 userData/knowledge.json）。 */
export class KnowledgeTool implements Tool {
  constructor(private userData: string) {}

  spec(): ToolSpec {
    return {
      type: "function",
      function: {
        name: "tool-knowledge",
        description: "在工作台知识库中检索文档，返回匹配片段。",
        parameters: {
          type: "object",
          properties: { q: { type: "string", description: "检索词" }, limit: { type: "number" } },
          required: ["q"],
        },
      },
    };
  }

  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    const q = String(args.q ?? "");
    if (!q) return { ok: true, data: { results: [] } };
    const s = q.toLowerCase();
    let docs: Doc[] = [];
    try {
      docs = JSON.parse(await readFile(join(this.userData, "knowledge.json"), "utf8")) as Doc[];
    } catch {
      return { ok: true, data: { results: [] } };
    }
    const limit = Math.min(10, Number(args.limit ?? 5) || 5);
    const results = docs
      .filter((d) => d.title.toLowerCase().includes(s) || d.content.toLowerCase().includes(s))
      .slice(0, limit)
      .map((d) => ({ title: d.title, snippet: d.content.slice(0, 400) }));
    ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: `knowledge.search "${q}" → ${results.length} 条` });
    return { ok: true, data: { results } };
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create(ctx) {
    const cfg = ctx.config() || {};
    const userData = (cfg["userData"] as string) || process.cwd();
    // 项目目录优先（知识库随项目隔离）
    return new KnowledgeTool((cfg["projectDir"] as string) || userData);
  },
};
