import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

/* ============================================================
  项目（多工作区）存储 —— 全局索引 + 每项目独立目录。
  让不同任务以【项目】划分、互不混淆、可切换。
    userData/projects.json        全局项目索引
    userData/projects/<id>/project.json
    userData/projects/<id>/workspace/   项目文件（智能体真实产出）
    userData/projects/<id>/memory.json
    userData/projects/<id>/history.json
    userData/projects/<id>/knowledge.json
  ============================================================ */

export interface ProjectMeta {
  id: string;
  title: string;
  goal: string;
  createdAt: number;
  status: string;
  agents: string[];
  active?: boolean;
}

const indexFile = (ud) => join(ud, "projects.json");
const pdir = (ud, id) => join(ud, "projects", id);

export function projectDir(ud: string, id: string): string {
  return pdir(ud, id);
}
export function projectWorkspace(ud: string, id: string): string {
  return join(pdir(ud, id), "workspace");
}

export function slugId(title: string): string {
  const base = title.trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "proj";
  return `${base}-${Date.now().toString(36)}`;
}

async function readIndex(ud: string): Promise<ProjectMeta[]> {
  try {
    return JSON.parse(await readFile(indexFile(ud), "utf8")) as ProjectMeta[];
  } catch {
    return [];
  }
}
async function writeIndex(ud: string, list: ProjectMeta[]) {
  await mkdir(ud, { recursive: true });
  await writeFile(indexFile(ud), JSON.stringify(list, null, 2), "utf8");
}

export async function listProjects(ud: string): Promise<ProjectMeta[]> {
  const list = await readIndex(ud);
  // 活跃的排最前
  return list.sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0));
}

export async function getProject(ud: string, id: string): Promise<ProjectMeta | undefined> {
  return (await readIndex(ud)).find((p) => p.id === id);
}

/** 当前活跃项目 id（全局索引里的 active 标记）。 */
export async function getActiveProject(ud: string): Promise<ProjectMeta | undefined> {
  const list = await readIndex(ud);
  return list.find((p) => p.active) || list[0]; // 无 active 则取第一个
}

/** 确保至少有一个项目（默认/首个），返回它并设为活跃。 */
export async function ensureProject(ud: string, title = "默认项目", goal = "在默认项目中开始一个任务。", agents: string[] = []): Promise<ProjectMeta> {
  const list = await readIndex(ud);
  let active = list.find((p) => p.active);
  if (!active) {
    const meta: ProjectMeta = { id: slugId(title), title, goal, createdAt: Date.now(), status: "running", agents, active: true };
    list.unshift(meta);
    await mkdir(pdir(ud, meta.id), { recursive: true });
    await mkdir(projectWorkspace(ud, meta.id), { recursive: true });
    await writeFile(join(pdir(ud, meta.id), "project.json"), JSON.stringify(meta, null, 2), "utf8");
    await writeIndex(ud, list);
    active = meta;
  }
  return active;
}

export async function createProject(ud: string, opts: { title: string; goal?: string; agents?: string[] }): Promise<ProjectMeta> {
  const list = await readIndex(ud);
  const meta: ProjectMeta = {
    id: slugId(opts.title || "新项目"),
    title: opts.title || "新项目",
    goal: opts.goal || "「" + (opts.title || "新项目") + "」：请把目标拆成并行的子任务，交给专家智能体完成。",
    createdAt: Date.now(),
    status: "running",
    agents: opts.agents || [],
    active: true,
  };
  // 取消其他 active
  for (const p of list) p.active = false;
  list.unshift(meta);
  await mkdir(pdir(ud, meta.id), { recursive: true });
  await mkdir(projectWorkspace(ud, meta.id), { recursive: true });
  await writeFile(join(pdir(ud, meta.id), "project.json"), JSON.stringify(meta, null, 2), "utf8");
  await writeIndex(ud, list);
  return meta;
}

/** 设为活跃（取消其他 active），返回该项目。 */
export async function setActiveProject(ud: string, id: string): Promise<ProjectMeta | undefined> {
  const list = await readIndex(ud);
  const meta = list.find((p) => p.id === id);
  if (!meta) return undefined;
  for (const p of list) p.active = p.id === id;
  await writeIndex(ud, list);
  return meta;
}

export async function touchProject(ud: string, id: string, patch: Partial<Pick<ProjectMeta, "status" | "agents">>) {
  const list = await readIndex(ud);
  const meta = list.find((p) => p.id === id);
  if (!meta) return;
  if (patch.status !== undefined) meta.status = patch.status;
  if (patch.agents !== undefined) meta.agents = patch.agents;
  await writeIndex(ud, list);
}

export async function deleteProject(ud: string, id: string): Promise<boolean> {
  const list = await readIndex(ud);
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return false;
  await writeIndex(ud, next);
  await rm(pdir(ud, id), { recursive: true, force: true });
  return true;
}
