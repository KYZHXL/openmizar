import { useEffect, useState } from "react";
import { Icon } from "../../shared/ui.jsx";
import { store, useStore } from "../../state/store";
import { useContextMenu, useTooltip } from "../../shared/interaction.jsx";
import { useToast, useBusy, Busy } from "../../shared/fx.jsx";

export const manifest = {
  id: "@openmizar/ui-panel-knowledge",
  name: "知识库",
  version: "0.1.0",
  category: "ui-panel",
  description: "知识库文档：智能体可检索，用户可维护。",
  panel: { mount: "knowledge", title: "知识库", icon: "book", order: 3 },
};

export default function KnowledgePanel() {
  const snap = useStore();
  const [q, setQ] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const menu = useContextMenu();
  const tip = useTooltip();
  const toast = useToast();
  const { busy: busyAdd, run: runAdd } = useBusy();
  const { run: runDel } = useBusy();
  useEffect(() => { store.loadKb(); }, []);

  const docs = q ? snap.kb.filter((d) => (d.title + d.content).toLowerCase().includes(q.toLowerCase())) : snap.kb;

  return (
    <div className="office">
      <div className="office-head">
        <h2 className="office-title">知识库</h2>
        <label className="workspace-search"><Icon.search /><input placeholder="检索知识库…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      <div className="kb-add">
        <input className="kb-input" placeholder="标题" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea className="kb-input" rows={2} placeholder="内容（供智能体检索）…" value={content} onChange={(e) => setContent(e.target.value)} />
        <Busy
          className="new-inline-task"
          busy={busyAdd}
          disabled={busyAdd || !title}
          onClick={() => runAdd(async () => {
            try {
              await store.kbAdd(title, content);
              setTitle("");
              setContent("");
              toast("文档已新增");
            } catch (e) {
              toast(String(e.message || e), "err");
            }
          })}
        >
          <Icon.plus /> 新增
        </Busy>
      </div>
      {docs.length ? (
        <div className="kb-list">
          {docs.map((d) => (
            <details
              className="kb-doc"
              key={d.id}
              onContextMenu={(e) => menu.open(e, [
                { label: "复制内容", hint: "clipboard", onClick: () => copyDoc(d, toast) },
                "-",
                { label: "删除文档", hint: "不可恢复", danger: true, onClick: () => runDel(async () => {
                  try {
                    await store.delDoc(d.id);
                    toast("文档已删除");
                  } catch (err) {
                    toast(String(err.message || err), "err");
                  }
                }) },
              ])}
              onMouseEnter={(e) => tip.show(e, <DocTip d={d} />)}
              onMouseLeave={tip.hide}
            >
              <summary>{d.title}<span className="kb-time">{new Date(d.ts).toLocaleDateString()}</span></summary>
              <pre className="kb-content">{d.content}</pre>
            </details>
          ))}
        </div>
      ) : q ? (
        <div className="office-empty">没有匹配「{q}」的文档。</div>
      ) : (
        <div className="office-empty">知识库为空。新增文档后，智能体可在任务中通过知识库工具检索。</div>
      )}
      {menu.menuEl}
      {tip.tipEl}
    </div>
  );
}

function DocTip({ d }) {
  return (
    <div>
      <div className="tip-title">{d.title}</div>
      <div className="tip-row faint"><span className="tip-k">更新</span>{new Date(d.ts).toLocaleString()}</div>
      <div className="tip-row"><span className="tip-k">内容</span><b>{d.content.length > 90 ? d.content.slice(0, 90) + "…" : d.content}</b></div>
    </div>
  );
}

async function copyDoc(d, toast) {
  const text = `${d.title}\n${d.content}`;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("当前环境不支持剪贴板");
    await navigator.clipboard.writeText(text);
    toast("已复制到剪贴板");
  } catch (e) {
    toast("复制失败：" + String(e.message || e), "err");
  }
}
