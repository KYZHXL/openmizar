// 面板插件注册表 —— import.meta.glob 自动发现 panels/*/index.jsx。
const modules = import.meta.glob("../panels/*/index.jsx", { eager: true });

export const panels = Object.entries(modules).map(([path, m]) => ({
  ...m.manifest,
  path,
  component: m.default,
}));

export const panelByMount = (mount) => panels.find((p) => p.panel?.mount === mount);
