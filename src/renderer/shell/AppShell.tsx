import { useCallback, useEffect, useState } from "react";
import { Avatar, Icon, IconGlyph } from "../shared/ui.jsx";
import { useTooltip } from "../shared/interaction.jsx";
import { useToast, useBusy, Busy } from "../shared/fx.jsx";
import { store, useStore } from "../state/store";
import { statusColor, statusLabel } from "../state/seed";
import { panelByMount, panels } from "../panels/registry.js";
import Settings from "./Settings.jsx";
import Onboarding from "./Onboarding.jsx";
import Drawer from "./Drawer.jsx";

const primaryNav = [
  { id: "workbench", label: "工作台", icon: "workbench" },
  { id: "projects", label: "我的项目", icon: "folder" },
  { id: "files", label: "文件", icon: "document" },
];

export default function AppShell() {
  const snap = useStore();
  const [mode, setMode] = useState("workbench");
  const [selectedId, setSelectedId] = useState("");
  const [dockOpen, setDockOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawer, setDrawer] = useState(null);
  const [sideCollapsed, setSideCollapsed] = useState(false);
  const [showOnboard, setShowOnboard] = useState(() => { try { return localStorage.getItem("mz_onboarded") !== "1" && !(window as any).openmizar?.skipOnboard; } catch { return false; } });
  const tip = useTooltip();
  const toast = useToast();
  const { busy: taskBusy, run: runTask } = useBusy();

  const newTask = useCallback(() => {
    if (taskBusy) return;
    runTask(async () => {
      setMode("workbench");
      store.restart();
      toast("已开始新任务", "ok");
    });
  }, [taskBusy, runTask, toast]);

  // 把 Ctrl+N 真正接上新建任务
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        newTask();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newTask]);

  useEffect(() => {
    store.start();
  }, []);

  // 舰队就绪后，默认选中第一个智能体
  useEffect(() => {
    if (!selectedId && snap.order[0]) setSelectedId(snap.order[0]);
  }, [snap.order, selectedId]);

  const agents = snap.order.map((id) => snap.agents[id]).filter(Boolean);
  const panel = panelByMount(mode);
  const Panel = panel?.component;
  const externalPanels = (snap.externalPanels || []) as any[];

  const openAgent = (id) => {
    setSelectedId(id);
    setMode("workbench");
    setDrawer(null);
  };

  const selectNav = (id) => {
    setMode(id);
    setDrawer(null);
  };

  const openDrawer = (m) => setDrawer(m || "toolbox");

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-logo" aria-hidden="true"><Icon.sparkle /></span>
          <div className="brand-copy">
            <div className="brand-name">OpenMizar</div>
            <div className="brand-sub">开源 AI 办公工作台</div>
          </div>
        </div>

        <div className="mode-toggle" role="tablist" aria-label="工作区模式">
          <button className={mode === "workbench" ? "active" : ""} onClick={() => setMode("workbench")}>
            <Icon.workbench /> 工作台
          </button>
          <button className={mode === "manage" ? "active" : ""} onClick={() => setMode("manage")}>
            <Icon.fleet /> Manage 舰队
          </button>
        </div>

        <div className="topbar-right">
          <ProjectSwitcher />
          <button className="agent-status-pill" title={snap.mission?.title || "Agent 工作状态"} onClick={() => setMode("manage")}>
            <span className="online-dot" />
            <span>Agent · 工作中</span>
            <Icon.chevron />
          </button>
          <button className="user-menu" type="button" title="用户菜单" onClick={() => setSettingsOpen(true)}>
            <span className="user-avatar">U</span>
            <span className="user-label">用户</span>
            <Icon.chevron />
          </button>
          <button className="icon-btn top-settings" title="设置" onClick={() => setSettingsOpen(true)}>
            <Icon.gear />
          </button>
        </div>
      </header>

      <div className={`app-body${sideCollapsed ? " side-collapsed" : ""}`}>
        <aside className="sidebar" aria-label="工作区导航">
          <Busy className="new-task-btn" busy={taskBusy} onClick={newTask}>
            <Icon.edit />
            <span>新建任务</span>
            <kbd>Ctrl+N</kbd>
          </Busy>

          <button className="sidebar-collapse" aria-label={sideCollapsed ? "展开侧栏" : "收起侧栏"} title={sideCollapsed ? "展开侧栏" : "收起侧栏"} onClick={() => setSideCollapsed((c) => !c)}>
            <Icon.chevron style={{ width: 15, height: 15, transform: sideCollapsed ? "rotate(270deg)" : "rotate(90deg)" }} />
            <span>收起侧栏</span>
          </button>

          <div className="sidebar-section">
            {primaryNav.map((item) => (
              <button
                key={item.id}
                className={`sidebar-item${item.id === mode ? " active" : ""}`}
                onClick={() => selectNav(item.id)}
              >
                <IconGlyph name={item.icon} />
                <span>{item.label}</span>
              </button>
            ))}
            <button className={`sidebar-item${drawer ? " active" : ""}`} onClick={() => openDrawer()} title="二级工作区：智能体/代码/插件/知识库/历史">
              <IconGlyph name="chevron" />
              <span>更多</span>
            </button>
          </div>

          <button className="sidebar-settings" aria-label="打开设置" onClick={() => setSettingsOpen(true)}>
            <Icon.gear /> <span>设置</span>
          </button>

          {/* 保留兼容选择器，同时把舰队入口放在轻量侧栏中。 */}
          <nav className="fleet-rail" aria-label="智能体舰队">
            <span className="rail-lead">舰队</span>
            {agents.map((a) => (
              <button
                key={a.id}
                className={`beacon${a.id === selectedId && mode === "workbench" ? " active" : ""}`}
                onClick={() => openAgent(a.id)}
                onMouseEnter={(e) => tip.show(e, <BeaconTip a={a} />)}
                onMouseLeave={tip.hide}
                style={{ ["--status-color"]: statusColor[a.status] }}
              >
                <span className={`lamp ${a.status}`} />
                <span className="b-name">{a.name}</span>
                <span className="b-role">{a.role}</span>
                <span className="b-pct">{a.progress}%</span>
              </button>
            ))}
          </nav>
        </aside>

        <main className="app-main">
          {Panel ? <Panel selectedId={selectedId} onSelect={setSelectedId} onOpen={openAgent} onNavigate={setMode} onOpenDrawer={openDrawer} onOpenSettings={() => setSettingsOpen(true)} /> : null}
        </main>
      </div>

      <div className={`dock${dockOpen ? " open" : ""}`}>
        <button className="dock-toggle" onClick={() => setDockOpen(!dockOpen)}>
          <Icon.activity /> <span>终端</span>
          <span className="dock-chevron">{dockOpen ? "收起" : "展开"}</span>
        </button>
        {dockOpen && panelByMount("dock")?.component ? (
          <div className="dock-panels">{renderDockPanels()}</div>
        ) : null}
      </div>

      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
      {drawer && <Drawer mount={drawer} onSelect={setDrawer} externals={externalPanels} onNavigate={(m) => { setMode(m); setDrawer(null); }} onClose={() => setDrawer(null)} />}
      {showOnboard && <Onboarding onDone={() => setShowOnboard(false)} />}
      {tip.tipEl}
    </div>
  );
}

function renderDockPanels() {
  return panels
    .filter((p) => p.panel?.mount === "dock")
    .map((p, i) => <p.component key={i} />);
}

/** 外部面板（dsh/插件声明的 remote ui-panel）—— 用 iframe 挂载，跨进程桥接。 */
function ExternalPanel({ panel }: { panel: any }) {
  if (!panel?.remote) {
    return <div className="office office-ext"><div className="office-empty">「{panel?.title || "外部面板"}」已注册，但未提供 remote 地址，无法渲染。</div></div>;
  }
  return (
    <iframe
      className="external-panel-frame"
      src={panel.remote}
      title={panel.title || "外部面板"}
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
    />
  );
}

function BeaconTip({ a }: { a: any }) {
  return (
    <div>
      <div className="tip-title">{a.name}</div>
      <div className="tip-row"><span className="tip-k">角色</span><b>{a.role}</b></div>
      <div className="tip-row"><span className="tip-k">状态</span><b>{statusLabel[a.status]}</b></div>
      <div className="tip-row" style={{ maxWidth: 280 }}><span className="tip-k">动作</span><b>{a.currentAction}</b></div>
      <div className="tip-row faint"><span className="tip-k">进度</span>{a.progress}%</div>
    </div>
  );
}

/** 项目切换器：以【项目】划分工作区，一个任务一个项目，点开即切换。 */
function ProjectSwitcher() {
  const snap = useStore();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const toast = useToast();
  const { busy, run } = useBusy();
  const projects = (snap.projects || []) as any[];
  const active = projects.find((p) => p.active) || projects[0];
  const create = () => {
    const t = title.trim();
    if (!t || busy) return;
    run(async () => {
      try {
        await store.createProject(t);
        toast("项目已创建", "ok");
        setTitle(""); setCreating(false); setOpen(false);
      } catch (e) {
        toast(String((e as any)?.message || e), "err");
      }
    });
  };
  const pick = (id: string) => {
    if (busy) return;
    run(async () => {
      try {
        await store.switchProject(id);
        toast("已切换项目", "ok");
        setOpen(false);
      } catch (e) {
        toast(String((e as any)?.message || e), "err");
      }
    });
  };
  return (
    <div className="project-switcher">
      <button className="project-switch-btn" type="button" onClick={() => setOpen((o) => !o)} title="切换项目">
        <Icon.folder /> <span className="ps-title">{active?.title || "选择项目"}</span> <Icon.chevron />
      </button>
      {open && (
        <div className="project-menu">
          <div className="pm-head">项目 · 切换工作区</div>
          <div className="pm-list">
            {projects.map((p) => (
              <button key={p.id} className={`pm-item${p.active ? " active" : ""}`} disabled={busy} onClick={() => pick(p.id)}>
                <span className="pm-name">{p.title}</span>
                <i className={`pm-dot ${p.status}`} />
              </button>
            ))}
            {projects.length === 0 && <div className="pm-empty">还没有项目</div>}
          </div>
          {creating ? (
            <div className="pm-create">
              <input autoFocus placeholder="新项目名称，如 官网改版" value={title} onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") create(); if (e.key === "Escape") { setCreating(false); setTitle(""); } }} />
              <Busy busy={busy} onClick={create} title="创建"><Icon.check /></Busy>
            </div>
          ) : (
            <button className="pm-new" disabled={busy} onClick={() => setCreating(true)}><Icon.plus /> 新建项目</button>
          )}
        </div>
      )}
    </div>
  );
}
