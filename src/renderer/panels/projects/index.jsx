import { useEffect, useState } from "react";
import { Icon } from "../../shared/ui.jsx";
import { store, useStore } from "../../state/store";
import { useContextMenu, useTooltip } from "../../shared/interaction.jsx";
import { useToast, useBusy, Busy, Spinner } from "../../shared/fx.jsx";

export const manifest = {
  id: "@openmizar/ui-panel-projects",
  name: "我的项目",
  version: "0.1.0",
  category: "ui-panel",
  description: "以【项目】划分工作区，一个任务一个项目，随时切换。",
  panel: { mount: "projects", title: "我的项目", icon: "folder", order: 1 },
};

const statusColor = { running: "var(--signal)", done: "var(--teal)", queued: "var(--amber)" };

export default function ProjectsPanel() {
  const snap = useStore();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [templateId, setTemplateId] = useState("blank");
  const [saving, setSaving] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [actingId, setActingId] = useState(null);
  const menu = useContextMenu();
  const tip = useTooltip();
  const toast = useToast();
  const createP = useBusy();
  const saveTpl = useBusy();
  const delTpl = useBusy();
  useEffect(() => { store.loadProjects(); store.loadProjectTemplates(); }, []);
  const create = () => {
    const t = title.trim();
    if (!t) { toast("请输入项目名称", "err"); return; }
    if (createP.busy) return;
    void createP.run(async () => {
      try {
        await store.createProject(t, goal.trim(), templateId);
        toast(`已创建并切换到「${t}」`);
        setTitle(""); setGoal(""); setCreating(false);
      } catch (e) {
        toast(String((e && e.message) || e), "err");
      }
    });
  };
  const doSwitch = async (id) => {
    if (actingId) return;
    setActingId(id);
    try {
      await store.switchProject(id);
      toast("已切换项目");
    } catch (e) {
      toast(String((e && e.message) || e), "err");
    } finally {
      setActingId(null);
    }
  };
  const doDelete = async (id) => {
    if (actingId) return;
    setActingId(id);
    try {
      await store.delProject(id);
      toast("项目已删除");
    } catch (e) {
      toast(String((e && e.message) || e), "err");
    } finally {
      setActingId(null);
    }
  };
  const tpls = snap.projectTemplates || [];
  const doSaveTemplate = () => {
    const n = saveName.trim();
    if (!n) { toast("请输入模板名称", "err"); return; }
    if (saveTpl.busy) return;
    void saveTpl.run(async () => {
      try {
        await store.saveTemplateAs(n);
        toast(`已保存模板「${n}」`);
        setSaveName(""); setSaving(false);
      } catch (e) {
        toast(String((e && e.message) || e), "err");
      }
    });
  };
  const useTemplate = (t) => { setTemplateId(t.id); setTitle(t.name + " 项目"); setCreating(true); toast(`已从模板「${t.name}」预填`, "info"); };
  const removeTemplate = (id) => {
    if (delTpl.busy) return;
    void delTpl.run(async () => {
      try {
        await store.deleteTemplate(id);
        toast("模板已删除");
      } catch (e) {
        toast(String((e && e.message) || e), "err");
      }
    });
  };

  return (
    <div className="office">
      <div className="office-head">
        <h2 className="office-title">我的项目</h2>
        <button className="new-inline-task" disabled={createP.busy} onClick={() => setCreating((c) => !c)}><Icon.plus /> 新建项目</button>
      </div>
      {creating && (
        <div className="kb-add" style={{ marginBottom: 14 }}>
          <input className="kb-input" placeholder="项目名称（如 官网改版 / 新店开业）" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          <input className="kb-input" placeholder="一句话目标（可选）" value={goal} onChange={(e) => setGoal(e.target.value)} />
          <div className="pw-cats">
            {(tpls.length ? tpls : [{ id: "blank", name: "空白项目", description: "" }]).map((t) => (
              <button key={t.id} className={`pw-cat${templateId === t.id ? " active" : ""}`} title={t.description} disabled={createP.busy} onClick={() => setTemplateId(t.id)}>
                {t.name}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Busy busy={createP.busy} className="new-inline-task" onClick={create}><Icon.check /> 创建并切换</Busy>
            <button className="tb" disabled={createP.busy} onClick={() => { setCreating(false); setTitle(""); setGoal(""); }}>取消</button>
          </div>
        </div>
      )}
      {snap.projects.length ? (
        <>
          <div className="office-subhead">共 {snap.projects.length} 个项目 · 点击卡片切换工作区，右键操作</div>
          <div className="project-grid">
            {snap.projects.map((p) => (
              <button
                className={`project-card is-selectable lift${p.active ? " selected" : ""}`}
                key={p.id}
                disabled={actingId === p.id}
                onClick={() => doSwitch(p.id)}
                onMouseEnter={(e) => tip.show(e, <ProjectTip p={p} statusColor={statusColor} />)}
                onMouseLeave={tip.hide}
                onContextMenu={(e) => menu.open(e, [
                  { icon: <Icon.workbench />, label: "切换到该项目", hint: "打开工作区", onClick: () => doSwitch(p.id) },
                  "-",
                  { icon: <Icon.alert />, label: "删除项目", hint: "不可恢复", danger: true, onClick: () => doDelete(p.id) },
                ])}
              >
                <div className="project-top">
                  <span className="project-title">{p.title}</span>
                  <span className="project-status" style={{ color: statusColor[p.status] || "var(--text-dim)" }}>
                    <i className="lamp" style={{ background: statusColor[p.status] || "var(--text-ghost)" }} />{actingId === p.id ? <Spinner /> : p.status}
                  </span>
                </div>
                <div className="project-goal">{p.goal}</div>
                <div className="project-meta">
                  <span>{p.agents?.join(" · ") || "—"}</span>
                  <span className="project-time">{new Date(p.createdAt).toLocaleString()}</span>
                </div>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="office-empty">暂无项目。左上角「新建项目」会把一个任务变成独立的工作区。</div>
      )}

      <div className="office-subhead">模板库 · 把你的项目一键另存为模板（阵容+技能+插件）</div>
      <div className="template-list">
        <div className="template-row" style={{ border: "1px dashed var(--line)" }}>
          <span className="template-avatar" style={{ background: "linear-gradient(145deg,#f2a93b,#c77d12)" }}>＋</span>
          {saving ? (
            <span className="template-copy">
              <input className="kb-input" placeholder="模板名称（如 我的官网模板）" value={saveName} onChange={(e) => setSaveName(e.target.value)} autoFocus
                onKeyDown={(e) => { if (e.key === "Enter") { doSaveTemplate(); } }} />
              <small>另存为模板</small>
            </span>
          ) : (
            <span className="template-copy"><strong>把当前项目存为模板</strong><small>录制当前项目的 agent 阵容、技能与插件</small></span>
          )}
          <Busy busy={saveTpl.busy} className="link-btn" onClick={() => { if (saving) { doSaveTemplate(); } else { setSaving(true); setSaveName(""); } }}>{saving ? "保存" : "存为模板"}</Busy>
          {saving && <button className="link-btn" disabled={saveTpl.busy} onClick={() => setSaving(false)}>取消</button>}
        </div>
        {(snap.projectTemplates || []).map((t) => (
          <div className="template-row" key={t.id}>
            <span className="template-avatar" style={{ background: t.custom ? "linear-gradient(145deg,#3ec8e0,#1479a8)" : "#9aa4bd" }}>{t.name[0]?.toUpperCase()}</span>
            <span className="template-copy"><strong>{t.name}</strong><small>{t.description}</small></span>
            <button className="link-btn" onClick={() => useTemplate(t)}>用它新建</button>
            {t.custom && <Busy busy={delTpl.busy} className="link-btn" onClick={() => removeTemplate(t.id)}>删除</Busy>}
          </div>
        ))}
      </div>

      {menu.menuEl}
      {tip.tipEl}
    </div>
  );
}

function ProjectTip({ p, statusColor }) {
  return (
    <div>
      <div className="tip-title">{p.title}</div>
      <div className="tip-row faint">{p.goal}</div>
      <div className="tip-row"><span className="tip-k">状态</span><b style={{ color: statusColor[p.status] }}>{p.status}</b></div>
      <div className="tip-row"><span className="tip-k">智能体</span><b>{p.agents?.join(" · ") || "—"}</b></div>
      <div className="tip-row faint"><span className="tip-k">创建</span>{new Date(p.createdAt).toLocaleString()}</div>
    </div>
  );
}
