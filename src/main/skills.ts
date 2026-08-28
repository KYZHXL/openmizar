import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

/* ============================================================
  技能（Skills）兼容层 —— 读取业界通用 Agent Skills（SKILL.md）。
  兼容目录：
    userData/skills/<名>/SKILL.md
    userData/.claude/skills/<名>/SKILL.md
    <项目目录>/skills/<名>/SKILL.md
  每个技能成为一个可调用的「工具」：智能体用 tool-skill(name) 取用其规程。
  ============================================================ */

export interface SkillMeta {
  id: string;
  name: string;
  description: string;
  body: string;
  source: string;
}

/** 极简 YAML frontmatter 解析（name/description/allowed-tools/model/metadata）。 */
export function parseSkillFile(text: string): { name: string; description: string; body: string; meta: Record<string, string> } {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  let name = "", description = "", body = text;
  const meta: Record<string, string> = {};
  if (m) {
    const fm = m[1];
    body = text.slice(m[0].length);
    for (const line of fm.split(/\r?\n/)) {
      const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.+)$/);
      if (kv) meta[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, "");
    }
    name = meta.name || "";
    description = meta.description || "";
  }
  return { name, description, body: body.trim(), meta };
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "skill";
}

/** 在给定第N层目录下寻找 <名>/SKILL.md。 */
async function scanDir(dir: string): Promise<SkillMeta[]> {
  try {
    await stat(dir);
  } catch {
    return [];
  }
  const out: SkillMeta[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const sf = join(dir, e.name, "SKILL.md");
    try {
      const text = await readFile(sf, "utf8");
      const parsed = parseSkillFile(text);
      if (parsed.name) {
        out.push({ id: parsed.name, name: parsed.name, description: parsed.description, body: parsed.body, source: sf });
      }
    } catch {}
  }
  return out;
}

/** 汇总所有来源的技能（全局 + .claude + 项目）。 */
export async function loadSkills(userData: string, projectDir: string): Promise<SkillMeta[]> {
  const dirs = [
    join(userData, "skills"),
    join(userData, ".claude", "skills"),
    join(projectDir, "skills"),
  ];
  const all: SkillMeta[] = [];
  const seen = new Set<string>();
  for (const d of dirs) {
    for (const s of await scanDir(d)) {
      if (!seen.has(s.name)) { seen.add(s.name); all.push(s); }
    }
  }
  return all;
}
