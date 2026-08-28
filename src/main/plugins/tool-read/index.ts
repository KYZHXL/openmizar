import type { PluginFactory, Tool, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import { getArtifact, listArtifacts } from "../store.js";
import manifest from "./manifest.json";

export class ReadTool implements Tool {
  spec(): ToolSpec {
    return {
      type: "function",
      function: {
        name: "tool-read",
        description: "从产物库读取工件或列出所有产物。",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "产物路径；缺省则列出全部" },
          },
        },
      },
    };
  }

  async run(args: Record<string, unknown>): Promise<ToolResult> {
    const path = args.path ? String(args.path) : undefined;
    if (!path) return { ok: true, data: { artifacts: listArtifacts() } };
    const a = getArtifact(path);
    if (!a) return { ok: false, error: `artifact not found: ${path}` };
    return { ok: true, data: { path, content: a.content, bytes: a.content.length } };
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new ReadTool();
  },
};
