import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PluginFactory, PluginManifest, RuntimeContext } from "../../shared/contracts.js";
import type { PluginRegistry } from "./plugin-registry.js";

/* ============================================================
  插件热装载 —— 让工作台「自己改装自己」。
  插件包 = 目录：manifest.json + index.js（纯 ESM，export const factory）。
  用动态 import() 直接载入（无需打包器），开发/打包后均可用。
  外部依赖请保持自包含（或用 CommonJS 风格的第三方，这里不做打包解析）。
  ============================================================ */

async function exists(p: string): Promise<boolean> {
  try { await stat(p); return true; } catch { return false; }
}

export async function loadPluginFromDir(dir: string, registry: PluginRegistry, ctx: RuntimeContext): Promise<PluginManifest> {
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as PluginManifest;
  const entry = manifest.entry || "index.mjs";
  const entryPath = join(dir, entry);
  if (!(await exists(entryPath))) throw new Error(`插件入口缺失：${entry}`);
  const url = pathToFileURL(entryPath).href;
  let mod: any;
  try {
    mod = await import(url);
  } catch (e: any) {
    throw new Error(`插件入口加载失败（需 .mjs 或 package.json type=module）：${e?.message ?? e}`);
  }
  const factory = mod.factory as PluginFactory;
  if (!factory?.manifest || typeof factory.create !== "function") throw new Error("插件需 export const factory = { manifest, create }");
  factory.manifest = { ...factory.manifest, ...manifest };
  registry.register(factory);
  registry.recreate([factory.manifest.id], ctx);
  ctx.log("harness", "stdout", `插件已装载：${factory.manifest.id}`);
  return factory.manifest;
}

export async function loadPluginsFromDir(dir: string, registry: PluginRegistry, ctx: RuntimeContext): Promise<PluginManifest[]> {
  const out: PluginManifest[] = [];
  let entries: import("node:fs").Dirent[] = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const d = join(dir, e.name);
    if (!(await exists(join(d, "manifest.json")))) continue;
    try { out.push(await loadPluginFromDir(d, registry, ctx)); } catch (err) {
      ctx.log("harness", "stderr", `插件 ${e.name} 载入失败: ${String(err)}`);
    }
  }
  return out;
}

export async function listPluginDirs(dir: string): Promise<{ id: string; name: string }[]> {
  let entries: import("node:fs").Dirent[] = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
  const out: { id: string; name: string }[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try {
      const m = JSON.parse(await readFile(join(dir, e.name, "manifest.json"), "utf8")) as PluginManifest;
      out.push({ id: m.id, name: m.name });
    } catch {}
  }
  return out;
}
