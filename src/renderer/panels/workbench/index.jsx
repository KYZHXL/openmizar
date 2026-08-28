import { useEffect, useRef, useState } from "react";
import { Avatar, Icon, ProgressBall, StatusLabel } from "../../shared/ui.jsx";
import { useToast, useBusy, Busy, Spinner } from "../../shared/fx.jsx";
import { Artifact } from "../../shared/Artifacts.jsx";
import { store, useAgent, useStore } from "../../state/store";
import { statusLabel } from "../../state/seed";

export const manifest = {
  id: "@openmizar/ui-panel-workbench",
  name: "工作台",
  version: "0.1.0",
  category: "ui-panel",
  description: "成品为主：左侧展台展示智能体产出，右侧一条对话；左右可折叠，折叠即成大展示台。",
  panel: { mount: "workbench", title: "工作台", icon: "workbench", order: 1 },
};

export default function WorkbenchPanel({ selectedId, onNavigate, onOpenDrawer, onOpenSettings }) {
  const snap = useStore();
  const id = selectedId || snap.order[0];
  const [stageFold, setStageFold] = useState(false); // 左展示台折叠
  const [chatFold, setChatFold] = useState(false);   // 右对话条折叠
  const composerRef = useRef(null);
  const agent = useAgent(id);
  // ⌘K 聚焦对话输入框
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); composerRef.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!agent) {
    return (
      <div className="wb2 wb2-empty">
        <div className="empty-state">正在装配工作区…</div>
      </div>
    );
  }

  // 左右互斥折叠：折叠一侧时另一侧自动张开，让展示台/对话各自撑满
  const toggleStage = () => { setChatFold(false); setStageFold((f) => !f); };
  const toggleChat = () => { setStageFold(false); setChatFold((f) => !f); };

  return (
    <div className={`wb2${chatFold ? " chat-folded" : ""}${stageFold ? " stage-folded" : ""}`}>
      <div className={`wb2-left${stageFold ? " folded" : ""}`}>
        {stageFold ? (
          <FoldRail label="返回展台" flip={false} onExpand={toggleStage} />
        ) : (
          <>
            <WorkspaceTabs onNavigate={onNavigate} onOpenDrawer={onOpenDrawer} />
            <StageHeader agent={agent} onOpenDrawer={onOpenDrawer} onOpenSettings={onOpenSettings} chatFold={chatFold} onToggleChat={toggleChat} onToggleStage={toggleStage} />
            {agent.blocked && (
              <div className="blocked-note">
                <span className="bi"><Icon.alert /></span>
                <div>
                  <div className="bt">{agent.blocked.title}</div>
                  <div className="bd">{agent.blocked.detail}</div>
                </div>
              </div>
            )}
            <div className="wb2-stage">
              <div className="stage-viewport">
                <Artifact agent={agent} />
              </div>
            </div>
            <ContextStrip agent={agent} />
          </>
        )}
      </div>
      <div className={`wb2-right${chatFold ? " folded" : ""}`}>
        {chatFold ? (
          <FoldRail label="展开对话" flip onExpand={toggleChat} />
        ) : (
          <DialogRail agent={agent} onNavigate={onNavigate} onOpenSettings={onOpenSettings} composerRef={composerRef} chatFold={chatFold} onToggleChat={toggleChat} />
        )}
      </div>
    </div>
  );
}

function WorkspaceTabs({ onNavigate, onOpenDrawer }) {
  const nav = (m) => onNavigate && onNavigate(m);
  return (
    <div className="workspace-tabs">
      <div className="workspace-tab-title"><Icon.sparkle /> Agent 工作台</div>
      <div className="workspace-tab-list" role="tablist" aria-label="工作台视图">
        <button className="active" onClick={() => nav("workbench")}>工作台</button>
        <button onClick={() => nav("manage")}>任务</button>
        <button onClick={() => onOpenDrawer?.("knowledge")}>笔记</button>
        <button onClick={() => nav("files")}>文档</button>
        <button onClick={() => nav("files")}>表格</button>
      </div>
    </div>
  );
}

function StageHeader({ agent, onOpenDrawer, onOpenSettings, chatFold, onToggleChat, onToggleStage }) {
  const toast = useToast();
  const { busy, run } = useBusy();
  const createTask = () =>
    run(async () => {
      try {
        store.designAgent("并行推进官网数据看板与接入文档", "", 2);
        toast("已创建新任务");
      } catch (e) {
        toast(String((e && e.message) || e), "err");
      }
    });
  return (
    <div className="stage-caption">
      <Avatar agent={agent} sm />
      <div className="stage-agent-copy">
        <div className="title">{agent.artifact?.title || agent.role}</div>
        <div className="sub">{agent.artifact?.sub || agent.currentAction}</div>
      </div>
      <span className="stage-spacer" />
      <button className="fold-btn" title={chatFold ? "展开对话" : "收起对话 · 大展示台"} aria-label={chatFold ? "展开对话" : "收起对话"} type="button" onClick={onToggleChat}>
        <Icon.chevron style={{ transform: chatFold ? "rotate(90deg)" : "rotate(-90deg)" }} /> {chatFold ? "展开对话" : "收起对话"}
      </button>
      <button className="fold-btn" title="折叠展台 · 专注对话" aria-label="收起展台" type="button" onClick={onToggleStage}>
        <Icon.chevron style={{ transform: "rotate(90deg)" }} /> 收起展台
      </button>
      <button className="stage-icon-btn" title="运行历史" type="button" onClick={() => onOpenDrawer?.("history")}><Icon.clock /></button>
      <button className="stage-icon-btn" title="工作台设置" type="button" onClick={onOpenSettings}><Icon.gear /></button>
      <Busy busy={busy} className="new-inline-task" type="button" onClick={createTask}>
        <Icon.plus /> 新建任务
      </Busy>
      <StatusLabel status={agent.status} />
      <ProgressBall value={agent.progress} size={34} />
    </div>
  );
}

/** 折叠后的细窄拉条：点击唤起被折叠的一侧。 */
function FoldRail({ label, flip = false, onExpand }) {
  return (
    <button className="fold-rail" title={label} aria-label={label} onClick={onExpand}>
      <Icon.chevron style={{ transform: flip ? "rotate(90deg)" : "rotate(-90deg)" }} />
      <span className="fold-label">{label}</span>
    </button>
  );
}

function ContextStrip({ agent }) {
  const tools = agent.tools;
  return (
    <div className="wb2-context">
      <div className="ctx-grid" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
        <div className="ctx-kpi"><div className="k">进度</div><div className="v">{agent.progress}<small>%</small></div></div>
        <div className="ctx-kpi"><div className="k">工具调用</div><div className="v">{tools.length}<small> 次</small></div></div>
        <div className="ctx-kpi"><div className="k">状态</div><div className="v text-value">{statusLabel[agent.status]}</div></div>
        <div className="ctx-kpi"><div className="k">交付类型</div><div className="v text-value">{agent.artifactType || "—"}</div></div>
      </div>
      <div className="context-details">
        <div className="rail-label">最近工具调用</div>
        {tools.length ? tools.slice(-3).map((t) => (
          <div key={t.name} className={`tool-chip ${t.state}`}>
            <span className="tc-ico">{t.state === "run" ? "◌" : "✓"}</span>{t.name}
          </div>
        )) : <div className="context-empty">尚无工具调用</div>}
        <div className="rail-label todo-label">待办</div>
        <div className="todo">
          {agent.subtasks.map((s) => (
            <div className={`item ${s.state}`} key={s.label}>
              <span className={`check ${s.state}`}>{s.state === "done" ? "✓" : ""}</span>
              <span className="lbl">{s.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DialogRail({ agent, onNavigate, onOpenSettings, composerRef, chatFold, onToggleChat }) {
  const msgs = agent.transcript;
  return (
    <div className="rail dialog-rail">
      <div className="rail-head dialog-head">
        <Avatar agent={agent} />
        <div className="dialog-agent-copy">
          <div className="dialog-name">{agent.name}<span>{agent.role}</span></div>
          <StatusLabel status={agent.status} />
        </div>
        <ProgressBall value={agent.progress} size={28} />
        <button className="rail-toggle" aria-label={chatFold ? "展开对话" : "收起对话"} title={chatFold ? "展开对话" : "收起对话"} type="button" onClick={onToggleChat}>
          <Icon.chevron style={{ transform: chatFold ? "rotate(90deg)" : "rotate(-90deg)" }} />
        </button>
      </div>
      <div className="rail-body dialog-body">
        {msgs.length === 0 && <div className="dialog-empty">主控正在拆解任务，稍后会把进展同步到这里。</div>}
        {msgs.map((m, i) => (
          <div className={`msg ${m.role === "user" ? "user-msg" : "agent-msg"}`} key={i}>
            <Avatar agent={{ name: m.role === "user" ? "你" : agent.name, color: m.role === "user" ? "#64748b" : agent.color, status: agent.status }} sm />
            <div className="body">
              <div className="who">{m.role === "user" ? "你" : agent.name}</div>
              <div className="txt">{renderText(m.text)}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="rail-foot">
        <Composer agentId={agent.id} onNavigate={onNavigate} onOpenSettings={onOpenSettings} composerRef={composerRef} />
      </div>
    </div>
  );
}

function Composer({ agentId, onNavigate, onOpenSettings, composerRef }) {
  const toast = useToast();
  const { busy, run } = useBusy();
  const onSubmit = (text) =>
    run(async () => {
      try {
        store.sendPrompt(agentId, text);
        toast("已发送");
      } catch (e) {
        toast(String((e && e.message) || e), "err");
      }
    });
  return (
    <div className="composer">
      <div className="box">
        <textarea
          ref={composerRef}
          rows={2}
          placeholder="发送消息，或输入 / 使用快捷指令..."
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              const value = e.target.value.trim();
              if (!value || busy) return;
              onSubmit(value);
              e.target.value = "";
            }
          }}
        />
        <div className="composer-row">
          <div className="composer-actions"><button type="button" title="添加附件" onClick={() => onNavigate?.("files")}><Icon.paperclip /></button><button type="button" title="输入设置" onClick={onOpenSettings}><Icon.sliders /></button><span className="hint">Enter 发送</span></div>
          <SendButton onSend={onSubmit} busy={busy} />
        </div>
      </div>
      <div className="composer-hints"><span>/ 总结文档</span><span>/ 生成 PPT</span><span>/ 分析数据</span><span>/ 编写代码</span></div>
    </div>
  );
}

function SendButton({ onSend, busy }) {
  return (
    <button className="send-btn" style={{ pointerEvents: "auto" }} disabled={busy} onClick={(e) => {
      if (busy) return;
      const textarea = e.currentTarget.closest(".composer").querySelector("textarea");
      const value = textarea.value.trim();
      if (!value) return;
      onSend(value);
      textarea.value = "";
    }}>
      {busy ? <Spinner /> : <Icon.send />} 发送
    </button>
  );
}

function renderText(text) {
  return text.split(/(`[^`]+`|@\w+)/g).map((seg, i) => {
    if (/^`.*`$/.test(seg)) return <code key={i}>{seg.slice(1, -1)}</code>;
    if (/^@\w+/.test(seg)) return <span className="hl" key={i}>{seg}</span>;
    return seg;
  });
}
