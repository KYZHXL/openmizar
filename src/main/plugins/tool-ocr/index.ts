import { readFile, mkdir, existsSync, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { PluginFactory, Tool, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

/**
 * 多语言 OCR —— 基于 Tesseract(tesseract.js)。traineddata 放 userData/tessdata，
 * 首次缺省从 tessdata.projectnaptha.com 下载，之后离线可用。
 */
export class OcrTool implements Tool {
  constructor(private root: string, private tessdata: string) {}

  private safe(target: string): string {
    const p = resolve(this.root, target || "");
    if (!p.startsWith(resolve(this.root))) throw new Error("path escapes workspace");
    return p;
  }

  private async ensureLang(lang: string) {
    await mkdir(this.tessdata, { recursive: true });
    for (const l of lang.split("+")) {
      const gz = join(this.tessdata, `${l}.traineddata.gz`);
      if (!existsSync(gz)) {
        const res = await fetch(`https://tessdata.projectnaptha.com/4.0.0/${l}.traineddata.gz`);
        if (res.ok) await writeFile(gz, Buffer.from(await res.arrayBuffer()));
      }
    }
  }

  spec(): ToolSpec {
    return {
      type: "function",
      function: { name: "tool-ocr", description: "对图片/扫描页做多语言文字识别（OCR）。", parameters: {
        type: "object",
        properties: { path: { type: "string", description: "工作区图片路径" }, lang: { type: "string", description: "如 chi_sim+eng" } },
        required: ["path"],
      } },
    };
  }

  async run(args: Record<string, unknown>): Promise<ToolResult> {
    const rel = String(args.path ?? "");
    const lang = String(args.lang ?? "chi_sim+eng");
    try {
      const fp = this.safe(rel);
      const r = await this.recognizeAbs(fp, lang);
      return r.ok ? { ok: true, data: { lang, text: r.text, confidence: r.confidence } } : { ok: false, error: r.error };
    } catch (e: any) {
      return { ok: false, error: String(e?.message ?? e) };
    }
  }

  /** 供 orchestrator 直接调用（非 agent 工具路径）。 */
  async recognizeAbs(absPath: string, lang: string): Promise<{ ok: boolean; text?: string; confidence?: number; error?: string }> {
    try {
      const { createWorker } = await import("tesseract.js");
      await this.ensureLang(lang);
      const worker = await createWorker(lang, 1, { langPath: this.tessdata });
      const { data } = await worker.recognize(absPath);
      await worker.terminate();
      return { ok: true, text: (data?.text || "").trim(), confidence: data?.confidence };
    } catch (e: any) {
      return { ok: false, error: String(e?.message ?? e) };
    }
  }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create(ctx) {
    const cfg = ctx.config() || {};
    const userData = (cfg["userData"] as string) || process.cwd();
    // 项目工作区优先；traineddata 全局
    const root = (cfg["workspaceDir"] as string) || join(userData, "workspace");
    return new OcrTool(root, join(userData, "tessdata"));
  },
};
