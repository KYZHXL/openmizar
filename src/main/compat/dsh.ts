import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PluginFactory, PluginManifest, RuntimeContext } from "../../shared/contracts.js";
import type { PluginRegistry } from "../harness/plugin-registry.js";

/* ============================================================
  DeepSeek Harness 兼容层 —— Cordis 风格插件。
  dsh 插件 = npm 包，主模块 export function apply(ctx, options)。
  ctx 提供 Cordis 接缝：ctx.tool(name, spec) / ctx.model(name, adapter) 等。
  这里给一个「Cordis-lite」shim，把 dsh 插件注册的工具/模型映射成 OpenMizar 原生插件。
  兼容契约（文档化）：apply(ctx, options) + ctx.tool(id, {description, parameters, run})
                           + ctx.model(id, {streamChat | generate})
  其它 seam（memory/agent/panel）暂不映射，跳过。
  ============================================================ */

async function exists(p: string): Promise<boolean> {
  try { await stat(p); return true; } catch { return false; }
}

function toOzmTool(id: string, def: any): PluginFactory {
  const name = id.replace(/^@?[a-z0-9_-]*\//, "");
  const spec = def?.spec ?? { description: def?.description || "来自 DeepSeek Harness 插件", parameters: def?.parameters || { type: "object", properties: {}, required: [] } };
  const run = def?.run || def;
  return {
    manifest: { id: "@openmizar/mcp-dsh-" + name, name: "DSH " + name, version: "0.1.0", category: "tool", entry: "index.ts" },
    create() {
      return {
        manifest: { id: "@openmizar/mcp-dsh-" + name, name: "DSH " + name, version: "0.1.0", category: "tool" },
        spec() { return { type: "function", function: { name, description: spec.description, parameters: spec.parameters } }; },
        async run(args, tctx) { return await run(args, tctx); },
      };
    },
  };
}

function toOzmModel(id: string, adapter: any): PluginFactory {
  const name = id.replace(/^@?[a-z0-9_-]*\//, "");
  return {
    manifest: { id: "@openmizar/mcp-dsh-model-" + name, name: "DSH model " + name, version: "0.1.0", category: "model", entry: "index.ts" },
    create() {
      return {
        manifest: { id: "@openmizar/mcp-dsh-model-" + name, name: "DSH model " + name, version: "0.1.0", category: "model" },
        async *streamChat(req: any) {
          if (adapter?.streamChat) yield* adapter.streamChat(req);
          else if (typeof adapter === "function") { yield { type: "token", delta: String(await adapter(req.messages?.[req.messages.length - 1]?.content || "")) }; yield { type: "done", text: "done" }; }
          else yield { type: "error", message: "dsh model 无 streamChat" };
        },
      };
    },
  };
}

function toOzmMemory(id: string, mem: any): PluginFactory {
  const name = id.replace(/^@?[a-z0-9_-]*\//, "");
  const fn = (m: any) => (typeof m === "function" ? m : () => m);
  return {
    manifest: { id: "@openmizar/mcp-dsh-mem-" + name, name: "DSH memory " + name, version: "0.1.0", category: "memory", entry: "index.ts" },
    create() {
      return {
        manifest: { id: "@openmizar/mcp-dsh-mem-" + name, name: "DSH memory " + name, version: "0.1.0", category: "memory" },
        write: async (e: any) => { if (mem?.write) return mem.write(e); },
        read: async (k: string) => (mem?.read ? mem.read(k).then((v: any) => v) : undefined),
        search: async (q: string, o?: any) => (mem?.search ? mem.search(q, o) : []),
        list: async (o?: any) => (mem?.list ? mem.list(o) : []),
      };
    },
  };
}

function toOzmAgent(id: string, loop: any): PluginFactory {
  const name = id.replace(/^@?[a-z0-9_-]*\//, "");
  return {
    manifest: { id: "@openmizar/mcp-dsh-agent-" + name, name: "DSH agent " + name, version: "0.1.0", category: "agent", agent: { loop: "single" }, entry: "index.ts" },
    create() {
      return {
        manifest: { id: "@openmizar/mcp-dsh-agent-" + name, name: "DSH agent " + name, version: "0.1.0", category: "agent", agent: { loop: "single" } },
        async run(mission: any, ctx: any) { if (loop?.run) return loop.run(mission, ctx); },
        async runOne(spec: any, ctx: any) { if (loop?.runOne) return loop.runOne(spec, ctx); if (loop?.run) return loop.run({ agents: [spec] }, ctx); },
      };
    },
  };
}

function toOzmPanel(id: string, panel: any): PluginFactory {
  const name = id.replace(/^@?[a-z0-9_-]*\//, "");
  const mount = panel?.mount || "dock";
  const panelDef = { mount, title: panel?.title || "DSH " + name, order: 99 };
  if (panel?.remote) (panelDef as any).remote = panel.remote;
  return {
    manifest: { id: "@openmizar/mcp-dsh-panel-" + name, name: "DSH panel " + name, version: "0.1.0", category: "ui-panel", panel: panelDef, entry: "index.ts" },
    create() { return { manifest: { id: "@openmizar/mcp-dsh-panel-" + name, name: "DSH panel " + name, version: "0.1.0", category: "ui-panel", panel: panelDef } }; },
  };
}

/** 载入一个 dsh 插件目录（含 package.json，main 导出 apply(ctx, options)）。 */
export async function loadDshPlugin(dir: string, registry: PluginRegistry, ctx: RuntimeContext): Promise<string[]> {
  let pkg: any = {};
  try { pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")); } catch {}
  const main = pkg.main || "index.js";
  const url = pathToFileURL(join(dir, main)).href;
  let mod: any;
  try {
    mod = await import(url);
  } catch (e: any) {
    ctx.log("harness", "stderr", `dsh 插件 ${dir} 入口加载失败（需 .mjs 或 package.json type=module）：${e?.message ?? e}`);
    return [];
  }
  const applyFn = mod.apply || mod.default?.apply;
  if (typeof applyFn !== "function") return [];
  const loaded: string[] = [];
  const register = (f: PluginFactory) => { registry.register(f); registry.recreate([f.manifest.id], ctx); loaded.push(f.manifest.id); };
  const shim = {
    tool: (id: string, def: any) => register(toOzmTool(id, def)),
    model: (id: string, a: any) => register(toOzmModel(id, a)),
    memory: (id: string, mem: any) => register(toOzmMemory(id, mem)),
    agent: (id: string, loop: any) => register(toOzmAgent(id, loop)),
    ai: (id: string, loop: any) => register(toOzmAgent(id, loop)),
    panel: (id: string, panel: any) => register(toOzmPanel(id, panel)),
    plugin: (id: string, def: any) => {
      // 通用：按 def.category 归类
      const cat = def?.category || "tool";
      if (cat === "model") register(toOzmModel(id, def));
      else if (cat === "memory") register(toOzmMemory(id, def));
      else if (cat === "agent") register(toOzmAgent(id, def));
      else if (cat === "ui-panel" || cat === "panel") register(toOzmPanel(id, def));
      else register(toOzmTool(id, def));
    },
    log: (t: string) => ctx.log("harness", "stdout", `[dsh] ${t}`),
  };
  try { await applyFn(shim, {}); } catch (e: any) { ctx.log("harness", "stderr", `dsh 插件 ${dir} apply 失败: ${String(e?.message ?? e)}`); }
  return loaded;
}

export async function loadDshPluginsFromDir(dir: string, registry: PluginRegistry, ctx: RuntimeContext): Promise<string[]> {
  const out: string[] = [];
  let entries: import("node:fs").Dirent[] = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const d = join(dir, e.name);
    if (!(await exists(join(d, "package.json")))) continue;
    out.push(...await loadDshPlugin(d, registry, ctx));
  }
  return out;
}
