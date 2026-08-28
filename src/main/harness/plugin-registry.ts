import type { PluginCategory, PluginFactory, PluginManifest, RuntimeContext } from "../../shared/contracts.js";

interface Entry {
  manifest: PluginManifest;
  factory: PluginFactory;
  instance: unknown | null;
  active: boolean;
  error?: string;
}

/**
 * 插件注册表 —— 「一切皆插件」的发现/装载接缝。
 * 后端插件默认由 generated.registry.ts 显式 register；API 按 register 设计，
 * 将来可换成从磁盘扫描后调用同一 register()。
 */
export class PluginRegistry {
  private entries = new Map<string, Entry>();

  register(factory: PluginFactory) {
    this.entries.set(factory.manifest.id, {
      manifest: factory.manifest,
      factory,
      instance: null,
      active: false,
    });
  }

  list(): { manifest: PluginManifest; active: boolean; error?: string }[] {
    return [...this.entries.values()].map((e) => ({
      manifest: e.manifest,
      active: e.active,
      error: e.error,
    }));
  }

  byCategory(category: PluginCategory) {
    return [...this.entries.values()].filter((e) => e.manifest.category === category);
  }

  get(id: string): Entry | undefined {
    return this.entries.get(id);
  }

  /** 卸载一个插件（自改装移除）。 */
  remove(id: string) {
    this.entries.delete(id);
  }

  /** 依 manifest.deps 做拓扑排序 */
  private depSort(entries: Entry[]): Entry[] {
    const out: Entry[] = [];
    const visited = new Map<string, boolean>();
    const visit = (id: string) => {
      if (visited.has(id)) return;
      visited.set(id, true);
      const e = this.entries.get(id);
      if (!e) return;
      for (const d of e.manifest.deps ?? []) visit(d);
      out.push(e);
    };
    for (const e of entries) visit(e.manifest.id);
    return out;
  }

  /** 按依赖顺序实例化并激活所有插件；单个失败不拖垮整体。 */
  activateAll(ctx: RuntimeContext) {
    const entries = this.depSort([...this.entries.values()]);
    for (const e of entries) {
      try {
        e.instance = e.factory.create(ctx);
        e.active = true;
      } catch (err) {
        e.active = false;
        e.error = String(err);
        ctx.log("harness", "stderr", `plugin ${e.manifest.id} 激活失败: ${String(err)}`);
      }
    }
  }

  /** 重新实例化若干插件（项目切换等场景：用新 ctx 重建实例）。 */
  recreate(ids: string[], ctx: RuntimeContext) {
    for (const id of ids) {
      const e = this.entries.get(id);
      if (!e) continue;
      try {
        e.instance = e.factory.create(ctx);
        e.active = true;
        e.error = undefined;
      } catch (err) {
        e.active = false;
        e.error = String(err);
        ctx.log("harness", "stderr", `plugin ${id} 重建失败: ${String(err)}`);
      }
    }
  }

  deactivateAll() {
    for (const e of this.entries.values()) {
      e.active = false;
      e.instance = null;
    }
  }
}
