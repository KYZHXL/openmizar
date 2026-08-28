import type { PluginFactory, Tool, ToolContext, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import { putArtifact } from "../store.js";
import manifest from "./manifest.json";

export class WriteTool implements Tool {
  spec(): ToolSpec {
    return {
      type: "function",
      function: {
        name: "tool-write",
        description: "把一个工件/文件写入工作台产物库。",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "产物路径" },
            content: { type: "string", description: "产物内容" },
          },
          required: ["path", "content"],
        },
      },
    };
  }

  async run(args: Record<string, unknown>): Promise<ToolResult> {
    const path = String(args.path ?? "output.txt");
    const content = String(args.content ?? "");
    const meta = putArtifact(path, content);
    return { ok: true, data: { path: meta.path, bytes: meta.bytes } };
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new WriteTool();
  },
};
