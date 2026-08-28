import { useEffect, useState } from "react";
import { store, useStore } from "../../state/store";
import { useContextMenu, useTooltip } from "../../shared/interaction.jsx";
import { useToast, useBusy, Spinner } from "../../shared/fx.jsx";

export const manifest = {
  id: "@openmizar/ui-panel-history",
  name: "历史记录",
  version: "0.1.0",
  category: "ui-panel",
  description: "任务执行事件的真实归档。",
  panel: { mount: "history", title: "历史记录", icon: "history", order: 2 },
};

const LABEL = { AgentStarted: "启动", AgentCompleted: "完成", AgentBlocked: "阻塞" };
const KIND = { AgentStarted: "跑", AgentCompleted: "✓", AgentBlocked: "!" };

export default function HistoryPanel() {
  const snap = useStore();
  const [selected, setSelected] = useState(null);
  const menu = useContextMenu();
  const tip = useTooltip();
  const toast = useToast();
  const { busy, run } = useBusy();
  useEffect(() => { store.loadHistory(""); }, []);
  const rows = [...snap.history].reverse();

  const copy = (h) => run(async () => {
    try {
      const text = `${h.who || "任务"} ${h.type} ${h.detail || ""} @ ${new Date(h.ts).toLocaleString()}`;
      if (!navigator.clipboard) throw new Error("当前环境不支持剪贴板");
      await navigator.clipboard.writeText(text);
      toast("已复制事件信息");
    } catch (e) {
      toast(`复制失败：${String((e && e.message) || e)}`, "err");
    }
  });

  const del = (h) => run(async () => {
    try {
      await store.delHistory(h.id);
      if (selected === h.id) setSelected(null);
      toast("已删除本条记录");
    } catch (e) {
      toast(String((e && e.message) || e), "err");
    }
  });

  return (
    <div className="office" aria-busy={busy}>
      <div className="office-head">
        <h2 className="office-title">历史记录</h2>
        <span className="office-subhead" style={{ margin: 0 }}>{rows.length} 条事件{busy && <Spinner />}</span>
      </div>
      {rows.length ? (
        <div className="history-list">
          {rows.map((h, i) => (
            <div
              className={`history-item is-selectable${selected === h.id ? " selected" : ""}`}
              key={h.id || i}
              onClick={() => setSelected(h.id || i)}
              onMouseEnter={(e) => tip.show(e, <HistoryTip h={h} />)}
              onMouseLeave={tip.hide}
              onContextMenu={(e) => {
                if (busy) return;
                menu.open(e, [
                  { label: "复制事件信息", hint: "clipboard", onClick: () => copy(h) },
                  "-",
                  { label: "删除本条记录", hint: "不可恢复", danger: true, onClick: () => del(h) },
                ]);
              }}
            >
              <span className="history-type" data-kind={h.type}><b style={{ marginRight: 4 }}>{KIND[h.type] || "·"}</b>{LABEL[h.type] || h.type}</span>
              <span className="history-detail">{h.who ? `${h.who}` : "任务"} {h.type === "AgentCompleted" ? "完成交付" : h.type === "AgentBlocked" ? "被阻塞" : "开始执行"}</span>
              <span className="history-time">{new Date(h.ts).toLocaleTimeString()}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="office-empty">还没有任何执行记录。运行一次任务后，真实轨迹会实时出现在这里。</div>
      )}
      {menu.menuEl}
      {tip.tipEl}
    </div>
  );
}

function HistoryTip({ h }) {
  return (
    <div>
      <div className="tip-title">{LABEL[h.type] || h.type} · {h.who || "任务"}</div>
      <div className="tip-row faint"><span className="tip-k">时间</span>{new Date(h.ts).toLocaleString()}</div>
      <div className="tip-row"><span className="tip-k">详情</span><b>{h.detail || "—"}</b></div>
      <div className="tip-row faint"><span className="tip-k">项目</span>{h.projectId || "—"}</div>
    </div>
  );
}
