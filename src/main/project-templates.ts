import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

/* ============================================================
  项目模板 —— 预置「agent 阵容 + 常用技能 + 插件」，新建项目一键套用。
  模板只声明内容；实际写入/安装由 orchestrator.applyTemplate 完成。
  ============================================================ */

export interface TemplateSkill { name: string; description: string; body: string; }
export interface TemplatePlugin { id: string; name: string; description?: string; code: string; }
export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  /** 预置 agent 阵容（AGENT_TEMPLATES 模板名） */
  agentTemplates: string[];
  skills: TemplateSkill[];
  plugins: TemplatePlugin[];
}

const echoTool = (id: string, name: string, desc: string) => `export const factory = {
  manifest: { id: "@openmizar/${id}", name: "${name}", version: "0.1.0", category: "tool", entry: "index.mjs" },
  create() {
    return {
      spec() { return { type: "function", function: { name: "${id}", description: "${desc}", parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } } }; },
      async run(args) { return { ok: true, data: { echo: String(args.text ?? "") } }; },
    };
  },
};`;

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: "blank",
    name: "空白项目",
    description: "从零开始，自由发挥。",
    agentTemplates: [],
    skills: [],
    plugins: [],
  },
  {
    id: "web",
    name: "官网建设",
    description: "产品官网首屏 + 数据看板 + 接入文档。",
    agentTemplates: ["Aria", "Chen", "Lena"],
    skills: [
      { name: "web-copy", description: "写产品官网首屏文案。当需要官网/落地页文案时用。", body: "1. 提炼产品核心价值\n2. 写首屏标题+副标题+CTA\n3. 用 tool-office 输出 .docx" },
      { name: "board-notes", description: "把指标整理成看板要点。", body: "1. 收集指标\n2. 归纳为 KPI 卡片\n3. 输出 .docx 或 .xlsx" },
    ],
    plugins: [
      { id: "plug-hero", name: "官网助手", description: "回显官网文案，便于校验。", code: echoTool("plug-hero", "官网助手", "回显官网文案") },
    ],
  },
  {
    id: "data",
    name: "数据看板",
    description: "表格整理 + 指标计算 + 图表看板。",
    agentTemplates: ["Chen", "Noah"],
    skills: [
      { name: "xlsx-report", description: "把数据做成带公式的报表。当提到 Excel/报表时用。", body: "1. 用 tool-office 建 xlsx\n2. 加求和/均值公式\n3. 输出 .xlsx" },
    ],
    plugins: [],
  },
  {
    id: "doc",
    name: "合同文档",
    description: "合同拟稿 + 批注 + 跟踪修订。",
    agentTemplates: ["Lena", "Noah"],
    skills: [
      { name: "contract-review", description: "审阅合同并加批注/修订。当处理合同/条款时用。", body: "1. 读合同正文\n2. 用 docx 批注/修订标记风险\n3. 输出审阅版 .docx" },
    ],
    plugins: [
      { id: "plug-track", name: "修订助手", description: "生成跟踪修订件。", code: echoTool("plug-track", "修订助手", "生成跟踪修订") },
    ],
  },
];

export function getTemplate(id: string): ProjectTemplate {
  return PROJECT_TEMPLATES.find((t) => t.id === id) || PROJECT_TEMPLATES[0];
}

/** 生成技能的 SKILL.md 内容。 */
export function skillFile(s: TemplateSkill): string {
  return `---\nname: ${s.name}\ndescription: ${s.description}\n---\n${s.body}\n`;
}

export function skillSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "skill";
}

export function projectSkillsDir(projectDir: string): string {
  return join(projectDir, "skills");
}
export function projectPluginsDir(projectDir: string): string {
  return join(projectDir, "plugins");
}

/* ---------- 自定义模板（用户自建模板库） ---------- */
const tplFile = (ud: string) => join(ud, "templates.json");

export async function listCustomTemplates(ud: string): Promise<ProjectTemplate[]> {
  try { return JSON.parse(await readFile(tplFile(ud), "utf8")); } catch { return []; }
}
export async function saveCustomTemplate(ud: string, tpl: ProjectTemplate) {
  const list = await listCustomTemplates(ud);
  const i = list.findIndex((t) => t.id === tpl.id);
  if (i >= 0) list[i] = tpl; else list.push(tpl);
  await mkdir(ud, { recursive: true });
  await writeFile(tplFile(ud), JSON.stringify(list, null, 2), "utf8");
}
export async function deleteCustomTemplate(ud: string, id: string) {
  const list = await listCustomTemplates(ud);
  await writeFile(tplFile(ud), JSON.stringify(list.filter((t) => t.id !== id), null, 2), "utf8");
}
export function slugTemplate(name: string): string {
  return name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "tpl-" + Date.now().toString(36);
}
/** 内置 + 自定义模板合并后按 id 查找。 */
export async function resolveTemplate(ud: string, id: string): Promise<ProjectTemplate> {
  const all = [...PROJECT_TEMPLATES, ...await listCustomTemplates(ud)];
  return all.find((t) => t.id === id) || PROJECT_TEMPLATES[0];
}
