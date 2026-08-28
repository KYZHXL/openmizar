import { execFile } from "node:child_process";
import type { PluginFactory, Tool, ToolContext, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

/**
 * 白名单 shell 工具 —— 绝不执行任意 shell。
 * 仅放行：node --version / node -v / echo <text> / pwd / date。
 */
export class ShellTool implements Tool {
  spec(): ToolSpec {
    return {
      type: "function",
      function: {
        name: "tool-shell",
        description: "在白名单内执行一条命令（node --version / echo / pwd / date）。",
        parameters: {
          type: "object",
          properties: { cmd: { type: "string", description: "要执行的命令" } },
          required: ["cmd"],
        },
      },
    };
  }

  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    const cmd = String(args.cmd ?? "").trim();
    ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: `$ ${cmd}` });

    if (cmd === "node --version" || cmd === "node -v") {
      return exec("node", ["--version"]).then((out) => {
        ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: out.trim() });
        return { ok: true, data: { output: out.trim() } };
      });
    }
    if (cmd === "pwd") {
      const out = process.cwd();
      ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: out });
      return Promise.resolve({ ok: true, data: { output: out } });
    }
    if (cmd === "date") {
      const out = new Date().toISOString();
      ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: out });
      return Promise.resolve({ ok: true, data: { output: out } });
    }
    if (cmd.startsWith("echo ")) {
      const out = cmd.slice(5);
      ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: out });
      return Promise.resolve({ ok: true, data: { output: out } });
    }
    return Promise.resolve({ ok: false, error: `command not whitelisted: ${cmd}` });
  }
}

function exec(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: 5000 }, (err, stdout, stderr) => {
      if (err) return reject(stderr || String(err));
      resolve(stdout);
    });
  });
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create() {
    return new ShellTool();
  },
};
