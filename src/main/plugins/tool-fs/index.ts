import { readFile, writeFile, readdir, mkdir, stat, rm } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import type { PluginFactory, Tool, ToolContext, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

/**
 * 工作区文件工具 —— 读写/列出/搜索 userData/workspace 下的真实文件。
 * 路径做规范化校验，杜绝越界工作区。
 */
export class FSTool implements Tool {
  constructor(private root: string) {}

  private safe(target: string): string {
    const p = resolve(this.root, target || "");
    if (!p.startsWith(resolve(this.root))) throw new Error("path escapes workspace");
    return p;
  }

  spec(): ToolSpec {
    return {
      type: "function",
      function: {
        name: "tool-fs",
        description: "在工作区读写/列出/搜索文件（产出真实文档、表格等）。",
        parameters: {
          type: "object",
          properties: {
            op: { type: "string", enum: ["write", "read", "list", "search", "del"] },
            path: { type: "string", description: "相对工作区的路径" },
            content: { type: "string", description: "写入内容（op=write）" },
            q: { type: "string", description: "搜索串（op=search）" },
          },
          required: ["op"],
        },
      },
    };
  }

  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    const op = String(args.op ?? "");
    const p = String(args.path ?? "untitled.txt");
    try {
      if (op === "write") {
        const content = String(args.content ?? "");
        const fp = this.safe(p);
        await mkdir(dirname(fp), { recursive: true });
        await writeFile(fp, content, "utf8");
        ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: `write ${p} (${Buffer.byteLength(content)}B)` });
        return { ok: true, data: { path: p, bytes: Buffer.byteLength(content), content } };
      }
      if (op === "read") {
        const content = await readFile(this.safe(p), "utf8");
        return { ok: true, data: { path: p, content } };
      }
      if (op === "list") {
        return { ok: true, data: { files: await this.listFiles() } };
      }
      if (op === "del") {
        const fp = this.safe(p);
        await rm(fp, { force: true });
        return { ok: true, data: { path: p } };
      }
      if (op === "search") {
        return { ok: true, data: { files: await this.searchFiles(String(args.q ?? "")) } };
      }
      return { ok: false, error: `unknown op: ${op}` };
    } catch (e: any) {
      return { ok: false, error: String(e?.message ?? e) };
    }
  }

  async listFiles(): Promise<{ name: string; size: number; mtime: number }[]> {
    try {
      const out: { name: string; size: number; mtime: number }[] = [];
      for (const f of await readdir(this.root, { withFileTypes: true })) {
        const fp = join(this.root, f.name);
        const s = await stat(fp);
        if (s.isFile()) out.push({ name: f.name, size: s.size, mtime: s.mtimeMs });
      }
      return out.sort((a, b) => b.mtime - a.mtime);
    } catch {
      return [];
    }
  }

  async delFile(name: string): Promise<boolean> {
    try {
      await this._rmSafe(name);
      return true;
    } catch {
      return false;
    }
  }

  private async _rmSafe(target: string) {
    await rm(this.safe(target), { force: true });
  }

  async searchFiles(q: string): Promise<string[]> {
    const files = await this.listFiles();
    const s = q.toLowerCase();
    if (!s) return files.map((f) => f.name);
    const matches: string[] = [];
    for (const f of files) {
      if (f.name.toLowerCase().includes(s)) matches.push(f.name);
      else {
        try {
          const c = await readFile(join(this.root, f.name), "utf8");
          if (c.toLowerCase().includes(s)) matches.push(f.name);
        } catch {}
      }
    }
    return matches;
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create(ctx) {
    const cfg = ctx.config() || {};
    // 项目工作区优先（多项目切换）；回退 userData/workspace
    const root = (cfg["workspaceDir"] as string) || join((cfg["userData"] as string) || process.cwd(), "workspace");
    return new FSTool(root);
  },
};
