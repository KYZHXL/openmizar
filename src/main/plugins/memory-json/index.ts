import { writeFile, readFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { MemoryBackend, MemoryEntry, PluginFactory } from "../../../shared/contracts.js";
import manifest from "./manifest.json";

interface Doc {
  id: string;
  title: string;
  content: string;
  ts: number;
}
interface Project {
  id: string;
  title: string;
  goal: string;
  createdAt: number;
  agents: string[];
  status: string;
}
interface ProjectEvent {
  id?: string;
  projectId: string;
  ts: number;
  type: string;
  who?: string;
  detail?: string;
}

/**
 * 多命名空间 JSON 存储：
 *  - memory    → 智能体记忆（MemoryBackend 契约）
 *  - projects  → 项目
 *  - history   → 执行历史
 *  - knowledge → 知识库文档
 */
export class JSONStore implements MemoryBackend {
  private memory = new Map<string, MemoryEntry>();
  private projects: Project[] = [];
  private history: ProjectEvent[] = [];
  private knowledge: Doc[] = [];
  private dir: string;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(userData: string) {
    this.dir = userData;
    void this.load();
  }

  private file(ns: string) {
    return join(this.dir, `${ns}.json`);
  }

  private async load() {
    for (const [ns, target] of [
      ["memory", "memory"],
      ["projects", "projects"],
      ["history", "history"],
      ["knowledge", "knowledge"],
    ] as const) {
      try {
        const raw = await readFile(this.file(ns), "utf8");
        const data = JSON.parse(raw);
        if (ns === "memory") for (const e of data as MemoryEntry[]) this.memory.set(e.key, e);
        else (this as any)[target] = data;
      } catch {
        // 首次运行
      }
    }
  }

  private flush(ns: string) {
    if (this.timers.has(ns)) clearTimeout(this.timers.get(ns)!);
    this.timers.set(
      ns,
      setTimeout(() => {
        const data =
          ns === "memory"
            ? [...this.memory.values()]
            : ns === "projects"
            ? this.projects
            : ns === "history"
            ? this.history
            : this.knowledge;
        void writeFile(this.file(ns), JSON.stringify(data, null, 2)).catch(() => {});
      }, 200)
    );
  }

  // ---- MemoryBackend ----
  async write(entry: MemoryEntry) {
    this.memory.set(entry.key, entry);
    this.flush("memory");
  }
  async read(key: string) {
    return this.memory.get(key);
  }
  async search(query: string, opts?: { limit?: number }) {
    const q = query.toLowerCase();
    return [...this.memory.values()]
      .filter((e) => e.key.toLowerCase().includes(q) || JSON.stringify(e.value).toLowerCase().includes(q))
      .slice(0, opts?.limit ?? 20);
  }
  async list(opts?: { limit?: number }) {
    return [...this.memory.values()].slice(0, opts?.limit ?? 50);
  }

  // ---- meta：项目 / 历史 / 知识库 ----
  putProject(p: Project) {
    const i = this.projects.findIndex((x) => x.id === p.id);
    if (i >= 0) this.projects[i] = p;
    else this.projects.unshift(p);
    this.flush("projects");
  }
  listProjects(): Project[] {
    return [...this.projects];
  }
  getProject(id: string): Project | undefined {
    return this.projects.find((p) => p.id === id);
  }

  logEvent(e: ProjectEvent) {
    this.history.push({ ...e, id: e.id || "evt-" + tsId() });
    this.history = this.history.slice(-200);
    this.flush("history");
  }
  listHistory(projectId: string): ProjectEvent[] {
    return projectId ? this.history.filter((h) => h.projectId === projectId) : [...this.history];
  }

  addDoc(doc: Doc) {
    this.knowledge.unshift(doc);
    this.flush("knowledge");
  }
  listDocs(): Doc[] {
    return [...this.knowledge];
  }
  searchDocs(q: string, limit = 12): Doc[] {
    const s = q.toLowerCase();
    return this.knowledge
      .filter((d) => d.title.toLowerCase().includes(s) || d.content.toLowerCase().includes(s))
      .slice(0, limit);
  }

  // ---- 删除（右键菜单 / 手动整理）----
  delProject(id: string) {
    this.projects = this.projects.filter((p) => p.id !== id);
    this.flush("projects");
  }
  delHistory(id: string) {
    this.history = this.history.filter((h) => h.id !== id);
    this.flush("history");
  }
  delDoc(id: string) {
    this.knowledge = this.knowledge.filter((d) => d.id !== id);
    this.flush("knowledge");
  }
}

function tsId() {
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create(ctx) {
    const cfg = ctx.config() || {};
    const userData = (cfg["userData"] as string) || process.cwd();
    // 项目目录优先：记忆/历史/知识库随项目隔离
    return new JSONStore((cfg["projectDir"] as string) || userData);
  },
};
