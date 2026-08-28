import { Icon } from "../../shared/ui.jsx";
import { useStore } from "../../state/store";

export const manifest = {
  id: "@openmizar/ui-panel-terminal",
  name: "终端",
  version: "0.1.0",
  category: "ui-panel",
  description: "停靠的全局执行日志流。",
  panel: { mount: "dock", title: "终端", icon: "terminal", order: 1 },
};

export default function TerminalPanel() {
  const snap = useStore();
  return (
    <div className="term" style={{ padding: "8px 14px", maxHeight: 220, overflow: "auto" }}>
      {snap.logs.length === 0 && <div style={{ color: "var(--text-ghost)" }}>— 事件日志 —</div>}
      {snap.logs.map((l) => (
        <div className="ln" key={l.id}>
          <span className="n">•</span>
          <span className="c">{l.line}</span>
        </div>
      ))}
    </div>
  );
}
