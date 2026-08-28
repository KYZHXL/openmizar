import { Avatar, Icon, StatusLabel } from "../../shared/ui.jsx";
import { useStore } from "../../state/store";
import { statusColor, statusLabel } from "../../state/seed";
import { useContextMenu, useTooltip } from "../../shared/interaction.jsx";
import { useToast, useBusy } from "../../shared/fx.jsx";

export const manifest = {
  id: "@openmizar/ui-panel-manage",
  name: "Manage 舰队",
  version: "0.1.0",
  category: "ui-panel",
  description: "一屏铺开并行智能体舰队：KPI + 卡片 + 编排事件流，智能体交互为主。",
  panel: { mount: "manage", title: "Manage 舰队", icon: "fleet" },
};

export default function ManageFleetPanel({ selectedId, onSelect, onOpen }) {
  const snap = useStore();
  const menu = useContextMenu();
  const tip = useTooltip();
  const toast = useToast();
  const { run } = useBusy();
  const openWorkbench = (id) =>
    run(async () => {
      try {
        onOpen(id);
        toast("已打开工作台", "ok");
      } catch (e) {
        toast(String(e?.message || e), "err");
      }
    });
  const showTools = (aa) => {
    const list = aa.tools.length ? aa.tools.map((t) => t.name).join("、") : "（尚未调用工具）";
    toast(`${aa.name} 已调用：${list}`, "info");
  };
  const agents = snap.order.map((id) => snap.agents[id]).filter(Boolean);
  const running = agents.filter((a) => a.status === "running").length;
  const done = agents.filter((a) => a.status === "done").length;
  const blocked = agents.filter((a) => a.status === "blocked").length;
  const queued = agents.filter((a) => a.status === "queued").length;

  return (
    <div className="manage">
      <div className="kpi-strip">
        {[
          { k: "并行智能体", v: running, sub: " 运行中", cls: "" },
          { k: "已交付", v: done, sub: " 完成", cls: "teal" },
          { k: "阻塞 / 排队", v: blocked + queued, sub: ` 阻塞${blocked} · 排队${queued}`, cls: "amber" },
          { k: "舰队规模", v: agents.length, sub: " agents", cls: "accent" },
        ].map((k) => (
          <div className="kpi-tile" key={k.k}>
            <div className="k">{k.k}</div>
            <div className={`v ${k.cls}`}>{k.v}<small>{k.sub}</small></div>
          </div>
        ))}
      </div>

      <div className="fleet-grid">
        {agents.length === 0 && (
          <div className="empty-state" style={{ gridColumn: "1 / -1", padding: "28px 0", textAlign: "center" }}>
            舰队为空 · 请到工作台编排智能体
          </div>
        )}
        {agents.map((a) => (
          <div
            role="button"
            tabIndex={0}
            className={`agent-card${a.id === selectedId ? " selected" : ""}`}
            key={a.id}
            style={{ ["--status-color"]: statusColor[a.status] }}
            onClick={() => onSelect(a.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(a.id);
              }
            }}
            onMouseEnter={(e) => tip.show(e, <AgentTip a={a} />)}
            onMouseLeave={tip.hide}
            onContextMenu={(e) => menu.open(e, [
              { icon: <Icon.workbench />, label: "打开工作台", hint: "查看成品", onClick: () => openWorkbench(a.id) },
              { icon: <Icon.activity />, label: "查看工具调用", hint: `${a.tools.length} 次`, onClick: () => showTools(a) },
            ])}
          >
            <div className="top">
              <Avatar agent={a} />
              <div className="names">
                <div className="name">{a.name}</div>
                <div className="role">{a.role}</div>
              </div>
              <span className="status"><StatusLabel status={a.status} /></span>
            </div>
            <div className="action">
              <span className="ac">{a.currentAction}</span>
            </div>
            <div className="bar"><i style={{ width: `${a.progress}%` }} /></div>
            <div className="meta">
              <span className="pct">{a.progress}%</span>
              <span>{a.artifactType || a.role}</span>
            </div>
            {a.id === selectedId && (
              <div className="card-open" onClick={(e) => { e.stopPropagation(); openWorkbench(a.id); }}>
                <span>打开工作台</span>
                <Icon.send style={{ width: 14, height: 14 }} />
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="orch">
        <div className="orch-head">
          <Icon.fleet style={{ width: 15, height: 15, color: "var(--text-faint)" }} />
          编排轨迹 · 跨智能体事件
          <span style={{ marginLeft: "auto", color: "var(--text-ghost)" }}>点击定位智能体</span>
        </div>
        <div className="orch-body">
          {snap.orch.length === 0 && (
            <div className="evt"><span className="dot" style={{ background: "var(--text-ghost)" }} /><div style={{ minWidth: 0 }}><div className="what">舰队启动中…</div></div></div>
          )}
          {snap.orch.map((e, i) => (
            <div className="evt" key={i} style={{ ["--status-color"]: e.ctx }}>
              <span className="dot" />
              <div style={{ minWidth: 0 }}>
                <div className="who">{e.who}</div>
                <div className="what">{e.what}</div>
                <div className="res">{e.res}</div>
              </div>
              <span className="when">{e.when}</span>
            </div>
          ))}
        </div>
      </div>
      {menu.menuEl}
      {tip.tipEl}
    </div>
  );
}

function AgentTip({ a }) {
  const running = a.tools.some((t) => t.state === "run");
  return (
    <div>
      <div className="tip-title">{a.name} <span style={{ fontWeight: 400, color: "var(--text-faint)" }}>· {a.role}</span></div>
      <div className="tip-row"><span className="tip-k">状态</span><b>{statusLabel[a.status]}</b></div>
      <div className="tip-row"><span className="tip-k">模型</span><b>{a.model?.replace("@openmizar/", "") || "—"}</b></div>
      <div className="tip-row" style={{ maxWidth: 300 }}><span className="tip-k">动作</span><b>{a.currentAction}</b></div>
      <div className="tip-row"><span className="tip-k">工具</span><b>{a.tools.length} 次调用{running ? " · 执行中" : ""}</b></div>
      <div className="tip-row faint"><span className="tip-k">进度</span>{a.progress}%</div>
    </div>
  );
}
