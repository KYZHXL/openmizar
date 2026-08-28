import { createPortal } from "react-dom";
import { Icon, IconGlyph } from "../shared/ui.jsx";
import { panelByMount } from "../panels/registry.js";

/* ============================================================
  二级抽屉 —— 主区保持最大化，右侧滑出收纳低频面板。
  抽屉内：窄二级导航（智能体/代码/插件/知识库/历史 + 外部面板） + 当前面板内容。
  ============================================================ */

export const SECONDARY = [
  { mount: "toolbox", label: "智能体", icon: "fleet" },
  { mount: "codegen", label: "代码生成", icon: "code" },
  { mount: "plugins", label: "插件工坊", icon: "code" },
  { mount: "knowledge", label: "知识库", icon: "book" },
  { mount: "history", label: "历史记录", icon: "history" },
];

export default function Drawer({ mount, onSelect, externals = [], onNavigate, onClose }) {
  const extItems = (externals || []).map((p) => ({ mount: p.id, label: p.title || "外部面板", remote: p.remote }));
  const items = [...SECONDARY, ...extItems];
  const active = items.some((s) => s.mount === mount) ? mount : "toolbox";
  const isExt = extItems.some((e) => e.mount === active);
  const ext = extItems.find((e) => e.mount === active);
  const Panel = panelByMount(active)?.component;
  return createPortal(
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-label="工作区抽屉" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-rail">
          <div className="drawer-title">工作区</div>
          {items.map((s) => (
            <button key={s.mount} className={`drawer-item${s.mount === active ? " active" : ""}`} onClick={() => onSelect?.(s.mount)}>
              <IconGlyph name={s.icon || "expand"} /> <span>{s.label}</span>
            </button>
          ))}
          <div className="drawer-sep" />
          <button className="drawer-item" onClick={onClose} title="收起"><Icon.collapse style={{ width: 15, height: 15 }} /> <span>收起</span></button>
        </div>
        <div className="drawer-body">
          {isExt && ext?.remote ? (
            <iframe className="external-panel-frame" src={ext.remote} title={ext.label} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" />
          ) : Panel ? (
            <Panel onNavigate={onNavigate} onOpenDrawer={onSelect} />
          ) : (
            <div className="drawer-empty">选择左栏条目</div>
          )}
        </div>
      </aside>
    </div>,
    document.body
  );
}
