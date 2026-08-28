import type { PluginRegistry } from "./harness/plugin-registry.js";
import type { PluginFactory } from "../shared/contracts.js";

async function withTimeout<T>(p: Promise<T>, ms: number, tag: string): Promise<T> {
  let t1: any;
  const timer = new Promise<never>((_, rej) => { t1 = setTimeout(() => rej(new Error(`${tag} 超时(${ms}ms)`)), ms); });
  try { return await Promise.race([p, timer]); } finally { clearTimeout(t1); }
}

/**
 * MCP 外部工具生态接入：
 * 读取 config.mcpServers（stdio server 清单），用 @modelcontextprotocol/sdk 连接，
 * 把每个 MCP 工具动态注册成 OpenMizar 原生工具（id = mcp_<server>_<tool>，spec 用其 inputSchema），
 * agent 即可像用原生工具一样调用任意 MCP 服务器工具。
 */
export async function setupMcpTools(
  registry: PluginRegistry,
  config: Record<string, unknown>,
  log: (t: string) => void
): Promise<string[]> {
  const servers = ((config.mcpServers) as Record<string, { command: string; args?: string[]; env?: Record<string, string> }>) || {};
  const ids: string[] = [];
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");

  for (const [name, s] of Object.entries(servers)) {
    let client: InstanceType<typeof Client> | null = null;
    try {
      client = new Client({ name: `openmizar-${name}`, version: "0.1.0" });
      const transport = new StdioClientTransport({ command: s.command, args: s.args || [], env: s.env || {} } as any);
      await withTimeout(client.connect(transport), 5000, `MCP ${name} 连接`);
      const tools = await withTimeout(client.listTools(), 5000, `MCP ${name} 工具列表`);
      const sb = sanitize(name);
      for (const t of tools.tools) {
        const short = `mcp_${sb}_${sanitize(t.name)}`;
        const thisClient = client;
        const factory: PluginFactory = {
          manifest: {
            id: short,
            name: t.name,
            version: "0.1",
            category: "tool",
            description: t.description || `MCP 工具（${name}）`,
            entry: "",
          },
          create() {
            return {
              spec: () => ({
                type: "function" as const,
                function: {
                  name: short,
                  description: t.description || `MCP 工具：${name}.${t.name}`,
                  parameters: normalizeSchema(t.inputSchema),
                },
              }),
              run: async (args: Record<string, unknown>) => {
                try {
                  const r = await thisClient.callTool({ name: t.name, arguments: args });
                  return { ok: true, data: r.content };
                } catch (e: any) {
                  return { ok: false, error: String(e?.message ?? e) };
                }
              },
            } as any;
          },
        };
        registry.register(factory);
        ids.push(short);
      }
      log(`MCP 服务器「${name}」已连接，工具：${tools.tools.map((t) => t.name).join(", ") || "（无）"}`);
    } catch (e: any) {
      log(`MCP 服务器「${name}」连接失败：${e?.message ?? e}`);
      try { await client?.close(); } catch {}
    }
  }
  return ids;
}

function sanitize(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "x";
}

function normalizeSchema(s: any): Record<string, unknown> {
  if (!s) return { type: "object", properties: {}, required: [] };
  return {
    type: "object",
    properties: (s.properties || {}) as Record<string, unknown>,
    required: (s.required || []) as string[],
  };
}
