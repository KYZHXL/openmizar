import { useEffect, useState } from "react";
import { IconGlyph } from "../../shared/ui.jsx";
import { useToast, useBusy, Busy } from "../../shared/fx.jsx";
import { store, useStore } from "../../state/store";

export const manifest = {
  id: "@openmizar/ui-panel-toolbox",
  name: "智能体",
  version: "0.1.0",
  category: "ui-panel",
  description: "描述一个目标，交给专家智能体完成——工具由智能体调用。",
  panel: { mount: "toolbox", title: "智能体", icon: "fleet", order: 4 },
};

const ROLES = [
  { id: "data", label: "数据分析", kind: "analyze", icon: "chart", placeholder: "把季度销售额整理成带公式的 Excel 报表…" },
  { id: "doc", label: "文档撰写", kind: "summarize", icon: "document", placeholder: "把下面的内容写成一份 Word 周报…" },
  { id: "translate", label: "翻译", kind: "translate", icon: "translate", placeholder: "把这段文字翻成中文并输出 Word…" },
  { id: "custom", label: "自由智能体", kind: "design", icon: "fleet", placeholder: "帮我完成一件具体的事，你来拆解和安排…" },
];

export default function AgentsPanel({ onNavigate }) {
  const snap = useStore();
  const [role, setRole] = useState("custom");
  const [goal, setGoal] = useState("");
  const [openSkill, setOpenSkill] = useState(null);
  const toast = useToast();
  const { busy: goBusy, run: runGo } = useBusy();
  const { busy: tplBusy, run: runAddTpl } = useBusy();
  useEffect(() => { store.loadTemplates(); store.loadSkills(); }, []);
  const chosen = ROLES.find((r) => r.id === role) || ROLES[3];

  const start = () => {
    const g = goal.trim();
    if (!g) { toast("请先描述要交给智能体做的事", "err"); return; }
    runGo(async () => {
      try {
        if (chosen.kind === "design") store.designAgent(g, "", 1);
        else store.runQuickTool(chosen.kind, g);
        toast(`已交给智能体：${chosen.label}`, "ok");
        setGoal("");
        onNavigate?.("workbench"); // 派发后切回展示台，让用户直接看到智能体产出
      } catch (e) {
        toast(String((e && e.message) || e), "err");
      }
    });
  };
  const addTemplate = (t) => {
    runAddTpl(async () => {
      try {
        store.designAgent(`围绕「${t.desc}」完成一件具体工作`, t.role, 1);
        toast(`已加入任务「${t.name}」`, "ok");
        onNavigate?.("workbench"); // 派发后切回展示台
      } catch (e) {
        toast(String((e && e.message) || e), "err");
      }
    });
  };

  return (
    <div className="office">
      <div className="office-head"><h2 className="office-title">智能体</h2></div>
      <div className="agent-goal">
        <div className="role-chips">
          {ROLES.map((r) => (
            <button key={r.id} className={`role-chip${role === r.id ? " on" : ""}`} onClick={() => setRole(r.id)}>
              <IconGlyph name={r.icon} /> {r.label}
            </button>
          ))}
        </div>
        <textarea className="kb-input" rows={3} placeholder={chosen.placeholder} value={goal} onChange={(e) => setGoal(e.target.value)} />
        <Busy className="send-btn" busy={goBusy} onClick={start}><IconGlyph name="fleet" /> {goBusy ? "派发中…" : "交给智能体"}</Busy>
        <div className="hint">你只描述目标；智能体会自己拆解、调用工具、产出真实文件。</div>
      </div>

      {snap.templates.length > 0 && (
        <>
          <div className="office-subhead">常用智能体模板</div>
          <div className="template-list">
            {snap.templates.map((t) => (
              <div className="template-row" key={t.name}>
                <span className="template-avatar" style={{ background: t.color }}>{t.name[0]}</span>
                <span className="template-copy"><strong>{t.name}</strong><small>{t.role}</small></span>
                <span className="template-desc">{t.desc}</span>
                <Busy className="link-btn" busy={tplBusy} onClick={() => addTemplate(t)}>加入任务</Busy>
              </div>
            ))}
          </div>
        </>
      )}
      {(snap.skills || []).length > 0 && (
        <>
          <div className="office-subhead">已装技能 Skills · 智能体可调用（来自 SKILL.md）</div>
          <div className="template-list">
            {snap.skills.map((s) => (
              <div className="template-row" key={s.name}>
                <span className="template-avatar" style={{ background: "linear-gradient(145deg,#34c9a1,#1f9a78)" }}>{s.name[0]?.toUpperCase()}</span>
                <span className="template-copy"><strong>{s.name}</strong><small>{s.description?.slice(0, 80) || "技能"}</small></span>
                <button className="link-btn" onClick={() => setOpenSkill(openSkill === s.name ? null : s.name)}>{openSkill === s.name ? "收起" : "查看规程"}</button>
              </div>
            ))}
          </div>
        </>
      )}
      {openSkill && (
        <div className="kb-doc" style={{ marginTop: 6 }}>
          <pre className="kb-content">{snap.skills.find((s) => s.name === openSkill)?.preview}</pre>
        </div>
      )}
    </div>
  );
}
