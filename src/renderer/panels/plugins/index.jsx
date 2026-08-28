import { useEffect, useState, useRef } from "react";
import { Icon } from "../../shared/ui.jsx";
import { store, useStore } from "../../state/store";
import { useToast, useBusy } from "../../shared/fx.jsx";

function b64(buf) {
  let s = ""; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}

export const manifest = {
  id: "@openmizar/ui-panel-plugins",
  name: "插件工坊",
  version: "0.1.0",
  category: "ui-panel",
  description: "让工作台自己改装自己：编写并安装新插件，即刻获得新能力。",
  panel: { mount: "plugins", title: "插件工坊", icon: "code", order: 6 },
};

const CATEGORIES = ["tool", "agent", "model"];
const TEMPLATES = {
  tool: `export const factory = {\n  manifest: { id: "@openmizar/my-plugin", name: "我的插件", version: "0.1.0", category: "tool", entry: "index.js" },\n  create() {\n    return {\n      spec() {\n        return { type: "function", function: {\n          name: "my-plugin",\n          description: "我的自建工具：回显文本。",\n          parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } } };\n      },\n      async run(args) { return { ok: true, data: { echo: String(args.text ?? "") } }; },\n    };\n  },\n};`,
  agent: `export const factory = {\n  manifest: { id: "@openmizar/my-agent", name: "我的智能体", version: "0.1.0", category: "agent", agent: { loop: "single" }, entry: "index.js" },\n  create() {\n    return {\n      async run(mission, ctx) {\n        for (const a of mission.agents || []) ctx.emit({ type: "AgentStatus", agentId: a.id, status: "done", progress: 100, currentAction: "已由我的智能体处理" });\n      },\n    };\n  },\n};`,
  model: `export const factory = {\n  manifest: { id: "@openmizar/my-model", name: "我的模型", version: "0.1.0", category: "model", entry: "index.js" },\n  create() {\n    return {\n      manifest: { id: "@openmizar/my-model", name: "我的模型", version: "0.1.0", category: "model" },\n      async *streamChat(req) {\n        yield { type: "token", delta: "你好，这是我的模型。" };\n        yield { type: "done", text: "done" };\n      },\n    };\n  },\n};`,
};

export default function PluginsPanel() {
  const snap = useStore();
  const toast = useToast();
  const [category, setCategory] = useState("tool");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [code, setCode] = useState(TEMPLATES.tool);
  const installBusy = useBusy();
  const zipBusy = useBusy();
  const [note, setNote] = useState("");
  const [expBusy, setExpBusy] = useState({});
  const [rmBusy, setRmBusy] = useState({});
  const [mkBusy, setMkBusy] = useState({});
  const nameRef = useRef(null);
  const fileRef = useRef(null);
  useEffect(() => { store.loadPlugins(); store.loadMarketPlugins(); }, []);

  const setCat = (c) => { setCategory(c); setCode(TEMPLATES[c]); };
  const perItem = (setter, key, fn) => {
    setter((m) => ({ ...m, [key]: true }));
    const start = Date.now();
    (async () => {
      try { await fn(); }
      finally {
        const wait = Math.max(0, 350 - (Date.now() - start));
        if (wait) await new Promise((r) => setTimeout(r, wait));
        setter((m) => ({ ...m, [key]: false }));
      }
    })();
  };
  const install = () => {
    if (!name.trim()) { setNote("请填写插件名称"); toast("请先填写插件名称", "err"); nameRef.current?.focus(); return; }
    installBusy.run(async () => {
      setNote("");
      try {
        await store.installPlugin({ name: name.trim(), category, description: description.trim(), code });
        setNote(`已安装插件「${name.trim()}」`);
        toast(`已安装插件「${name.trim()}」`, "ok");
        setName(""); setDescription("");
      } catch (e) {
        setNote(String(e?.message || e));
        toast(`安装失败：${String(e?.message || e)}`, "err");
      }
    });
  };
  const doExport = (p) => perItem(setExpBusy, p.id, async () => {
    try {
      const r = await store.exportPlugin(p.id);
      if (r?.ok) toast(`已导出：${r.path}`, "ok");
      else toast(`导出失败：${r?.error || ""}`, "err");
    } catch (e) { toast(`导出失败：${String(e?.message || e)}`, "err"); }
  });
  const doImportZip = (file) => {
    if (!file) return;
    zipBusy.run(async () => {
      setNote("正在导入插件…");
      try {
        const base64 = await file.arrayBuffer().then((buf) => b64(buf));
        await store.importPluginZip(file.name.replace(/\.zip$/i, ""), base64);
        setNote(`已从 zip 安装：${file.name}`);
        toast(`已从 zip 安装：${file.name}`, "ok");
      } catch (e) {
        setNote(`导入失败：${String(e?.message || e)}`);
        toast(`导入失败：${String(e?.message || e)}`, "err");
      }
    });
  };
  const doMarketInstall = (p) => perItem(setMkBusy, p.id, async () => {
    try {
      await store.installMarketPlugin(p.id);
      toast(`已安装「${p.name}」`, "ok");
    } catch (e) { toast(`市场安装失败：${String(e?.message || e)}`, "err"); }
  });
  const doRemove = (p) => perItem(setRmBusy, p.id, async () => {
    try {
      await store.removePlugin(p.id);
      toast(`已移除「${p.name}」`, "ok");
    } catch (e) { toast(`移除失败：${String(e?.message || e)}`, "err"); }
  });

  return (
    <div className="office">
      <div className="office-head">
        <h2 className="office-title">插件工坊</h2>
        <span className="office-subhead" style={{ margin: 0 }}>工作台可自我改装：写一个插件，即刻拥有新能力</span>
        <button className="new-inline-task" onClick={() => fileRef.current?.click()} disabled={zipBusy.busy}>{zipBusy.busy ? "导入中…" : <><Icon.paperclip /> 从 zip 安装</>}</button>
        <input ref={fileRef} type="file" accept=".zip,application/zip" style={{ display: "none" }} onChange={(e) => { doImportZip(e.target.files?.[0]); e.target.value = ""; }} />
      </div>

      {(snap.marketPlugins || []).length > 0 && (
        <>
          <div className="office-subhead">插件市场 · 一键安装</div>
          <div className="market-grid">
            {snap.marketPlugins.map((p) => {
              const installed = (snap.plugins || []).some((x) => x.id === p.id);
              return (
                <div className="tool-card" key={p.id}>
                  <div className="tool-card-head">
                    <strong>{p.name}</strong>
                    <span className="market-ver">v{p.version}</span>
                  </div>
                  <div className="market-desc">{p.description}</div>
                  <button className="ghost-btn tool-run" disabled={installed || mkBusy[p.id]} onClick={() => doMarketInstall(p)}>{installed ? "已安装" : mkBusy[p.id] ? "安装中…" : "安装"}</button>
                </div>
              );
            })}
          </div>
        </>
      )}

      <div className="pw-grid">
        <div className="pw-create">
          <div className="office-subhead">新建插件</div>
          <div className="pw-cats">
            {CATEGORIES.map((c) => (
              <button key={c} className={`pw-cat${category === c ? " active" : ""}`} onClick={() => setCat(c)}>
                {c}
              </button>
            ))}
          </div>
          <input ref={nameRef} className="kb-input" placeholder="插件名称（如 我的翻译器）" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="kb-input" placeholder="一句话描述（智能体如何用它）" value={description} onChange={(e) => setDescription(e.target.value)} />
          <textarea className="kb-input pw-code" rows={14} value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} />
          <button className="new-inline-task" onClick={install} disabled={installBusy.busy}>{installBusy.busy ? "安装中…" : "⚠ 安装插件"}</button>
          {note && <div className="file-note">{note}</div>}
          <div className="pw-hint">{'插件为纯 ESM index.js，export const factory = { manifest, create }。安装后即可被智能体调用 / 作为模型使用。'}</div>
        </div>

        <div className="pw-list">
          <div className="office-subhead">已装插件</div>
          {(snap.plugins || []).length ? snap.plugins.map((p) => (
            <div className="template-row" key={p.id}>
              <span className="template-avatar" style={{ background: "linear-gradient(145deg,#4c8dff,#2b5fd4)" }}>{p.name[0]?.toUpperCase()}</span>
              <span className="template-copy"><strong>{p.name}</strong><small>{p.id}</small></span>
              <button className="link-btn" disabled={expBusy[p.id]} onClick={() => doExport(p)}>{expBusy[p.id] ? "导出中…" : "导出"}</button>
              <button className="link-btn" disabled={rmBusy[p.id]} onClick={() => doRemove(p)}>{rmBusy[p.id] ? "移除中…" : "移除"}</button>
            </div>
          )) : <div className="office-empty">还没有自建插件。用一个最小插件开始：改一个名字、点「安装插件」即生效。</div>}
        </div>
      </div>
    </div>
  );
}
