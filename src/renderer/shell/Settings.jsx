import { useEffect, useState } from "react";
import { Icon } from "../shared/ui.jsx";
import { store, useStore } from "../state/store";
import { useToast, useBusy, Busy } from "../shared/fx.jsx";

const SIM = "@openmizar/model-sim";
const ANTH = "@openmizar/model-anthropic";
const SECTIONS = [
  { id: "model", label: "模型" },
  { id: "project", label: "项目" },
  { id: "plugin", label: "插件" },
  { id: "skill", label: "技能" },
  { id: "about", label: "关于" },
];

function guessProvider(cfg) {
  const def = cfg?.model?.default;
  if (def === SIM) return "sim";
  if (def === ANTH) return "anthropic";
  const base = ((cfg?.model?.["@openmizar/model-ds"] || {}).baseURL || "").toLowerCase();
  if (base.includes("aliyuncs")) return "dashscope";
  if (base.includes("moonshot")) return "moonshot";
  if (base.includes("bigmodel")) return "zhipu";
  if (base.includes("siliconflow")) return "siliconflow";
  if (base.includes("openrouter")) return "openrouter";
  if (base.includes("11434")) return "ollama";
  if (base.includes("openai.com")) return "openai";
  if (base.includes("deepseek")) return "deepseek";
  return "deepseek";
}

export default function Settings({ onClose }) {
  const [section, setSection] = useState("model");
  const toast = useToast();
  return (
    <div className="settings-backdrop" onClick={onClose}>
      <div className="settings settings-wide" onClick={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <span className="settings-logo" aria-hidden="true"><Icon.sparkle /></span>
          <div>
            <div className="settings-title">设置</div>
            <div className="settings-sub">OpenMizar · 兼容几乎所有 LLM API</div>
          </div>
          <button className="icon-btn" title="关闭" onClick={onClose} style={{ marginLeft: "auto" }}>
            <Icon.collapse style={{ width: 15, height: 15 }} />
          </button>
        </div>
        <div className="settings-tabs">
          {SECTIONS.map((s) => <button key={s.id} className={`stab${section === s.id ? " on" : ""}`} onClick={() => setSection(s.id)}>{s.label}</button>)}
        </div>
        <div className="settings-section">
          {section === "model" && <ModelSection toast={toast} />}
          {section === "project" && <ProjectSection toast={toast} />}
          {section === "plugin" && <PluginSection toast={toast} />}
          {section === "skill" && <SkillSection toast={toast} />}
          {section === "about" && <AboutSection toast={toast} />}
        </div>
      </div>
    </div>
  );
}

function ModelSection({ toast }) {
  const [providers, setProviders] = useState([]);
  const [cfg, setCfg] = useState(null);
  const [providerId, setProviderId] = useState("deepseek");
  const [apiKey, setApiKey] = useState(""); const [baseURL, setBaseURL] = useState(""); const [model, setModel] = useState("");
  const [testing, setTesting] = useState(false); const [testOut, setTestOut] = useState("");
  useEffect(() => {
    (async () => {
      const pl = (await store.listProviders()) || []; setProviders(pl);
      const c = (await store.getConfig()) || {}; setCfg(c);
      const p = guessProvider(c); setProviderId(p);
      if (p === "sim") return;
      const prov = pl.find((x) => x.id === p) || pl.find((x) => x.id === "deepseek");
      const ac = c?.model?.[prov?.adapterId] || {};
      setApiKey(ac.apiKey || ""); setBaseURL(ac.baseURL || prov?.baseURL || ""); setModel(ac.model || prov?.model || "");
    })();
  }, []);
  const sel = providers.find((p) => p.id === providerId) || { adapterId: SIM, kind: "openai", baseURL: "", model: "", needsKey: false };
  const isSim = providerId === "sim"; const adapterId = isSim ? SIM : sel.adapterId;
  const pick = (id) => { setProviderId(id); setTestOut(""); if (id === "sim") return; const p = providers.find((x) => x.id === id); if (!p) { setBaseURL(""); setModel(""); return; } setBaseURL(p.baseURL); setModel(p.model); setApiKey(cfg?.model?.[p.adapterId]?.apiKey || ""); };
  const test = async () => {
    if (isSim) { setTestOut("仿真模型离线可用，无需 key"); return; }
    setTesting(true); setTestOut("");
    try { const r = await store.testModelAdapter({ adapterId, baseURL, apiKey, model }); setTestOut(r.ok ? `✓ 连接成功：${r.text || "ok"}` : `✗ 失败：${r.error || "无"}`); r.ok ? toast("模型连接成功") : toast("模型连接失败", "err"); }
    catch (e) { setTestOut("✗ " + String(e.message || e)); toast("模型连接失败", "err"); }
    setTesting(false);
  };
  const save = async () => { store.setModelConfig("default", { adapter: adapterId }); if (!isSim) store.setModelConfig(adapterId, { apiKey, baseURL, model }); toast("已保存并启用所选模型"); };
  return (
    <div className="adapter-form">
      <div className="provider-grid">
        <button className={`provider-chip${providerId === "sim" ? " on" : ""}`} onClick={() => pick("sim")}>仿真(离线)</button>
        {(providers || []).map((p) => <button key={p.id} className={`provider-chip${providerId === p.id ? " on" : ""}`} title={p.doc} onClick={() => pick(p.id)}>{p.label}</button>)}
        <button className={`provider-chip${providerId === "custom" ? " on" : ""}`} onClick={() => { setProviderId("custom"); setBaseURL(""); setModel(""); setTestOut(""); }}>自定义</button>
      </div>
      {!isSim && (
        <>
          <label className="field"><span>Base URL（OpenAI 兼容 / Anthropic）</span><input value={baseURL} onChange={(e) => setBaseURL(e.target.value)} /></label>
          <label className="field"><span>模型名</span><input value={model} onChange={(e) => setModel(e.target.value)} /></label>
          <label className="field"><span>API Key</span><input type="password" value={apiKey} placeholder={sel.needsKey ? "sk-…" : "本地模型可留空"} onChange={(e) => setApiKey(e.target.value)} /></label>
          <div className="test-row">
            <Busy className="ghost-btn" busy={testing} onClick={test}>{(testing ? "测试中…" : "测试连接")}</Busy>
            {testOut && <span className="test-out">{testOut}</span>}
          </div>
        </>
      )}
      <Busy className="send-btn" busy={false} onClick={save} style={{ alignSelf: "flex-start" }}>保存配置</Busy>
      <div className="hint">OpenAI 兼容端点（DeepSeek/OpenAI/Moonshot/千问/GLM/SiliconFlow/OpenRouter/Ollama…）与 Anthropic 原生均支持。</div>
    </div>
  );
}

function ProjectSection({ toast }) {
  const snap = useStore();
  const [tplName, setTplName] = useState(""); const { busy: saveBusy, run: runSave } = useBusy();
  useEffect(() => { store.loadProjects(); store.loadProjectTemplates(); }, []);
  const projs = snap.projects || []; const tpls = snap.projectTemplates || [];
  const saveTpl = () => { const n = tplName.trim(); if (!n) { toast("请输入模板名称", "err"); return; } runSave(async () => { await store.saveTemplateAs(n); setTplName(""); toast("已保存为模板"); }); };
  return (
    <div>
      <div className="office-subhead">项目（点击切换工作区）</div>
      <div className="template-list">
        {projs.map((p) => (
          <div className="template-row" key={p.id}>
            <span className="template-copy"><strong>{p.title}</strong><small>{p.status}{p.active ? " · 当前" : ""}</small></span>
            <Busy className="link-btn" busy={false} onClick={() => store.switchProject(p.id)}>切换</Busy>
            <button className="link-btn" onClick={() => store.delProject(p.id)}>删除</button>
          </div>
        ))}
        {projs.length === 0 && <div className="office-empty">还没有项目。</div>}
      </div>
      <div className="office-subhead">项目模板（内置 + 自定义）</div>
      <div className="kb-add" style={{ marginBottom: 8 }}>
        <input className="kb-input" placeholder="把当前项目另存为模板的名称…" value={tplName} onChange={(e) => setTplName(e.target.value)} />
        <Busy className="new-inline-task" busy={saveBusy} onClick={saveTpl}><Icon.plus /> 存为模板</Busy>
      </div>
      <div className="template-list">
        {tpls.map((t) => (
          <div className="template-row" key={t.id}>
            <span className="template-copy"><strong>{t.name}</strong><small>{t.description}</small></span>
            <button className="link-btn" onClick={() => { toast("已在新建项目时可选此模板"); }}>选用</button>
            {t.custom && <button className="link-btn" onClick={() => store.deleteTemplate(t.id)}>删除</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

function PluginSection({ toast }) {
  const snap = useStore();
  const { busy: miBusy, run: runMi } = useBusy();
  useEffect(() => { store.loadPlugins(); store.loadMarketPlugins(); }, []);
  const installMarket = (id) => runMi(async () => { await store.installMarketPlugin(id); toast("已安装"); });
  return (
    <div>
      <div className="office-subhead">已装插件</div>
      <div className="template-list">
        {(snap.plugins || []).map((p) => (
          <div className="template-row" key={p.id}>
            <span className="template-copy"><strong>{p.name}</strong><small>{p.id}</small></span>
            <button className="link-btn" onClick={async () => { const r = await store.exportPlugin(p.id); toast(r?.ok ? `已导出 ${r.path}` : "导出失败", r?.ok ? "ok" : "err"); }}>导出</button>
            <button className="link-btn" onClick={() => store.removePlugin(p.id)}>移除</button>
          </div>
        ))}
        {(snap.plugins || []).length === 0 && <div className="office-empty">还没有自装插件。</div>}
      </div>
      <div className="office-subhead">插件市场 · 一键安装</div>
      <div className="market-grid">
        {(snap.marketPlugins || []).map((p) => (
          <div className="tool-card" key={p.id}>
            <div className="tool-card-head"><strong>{p.name}</strong><span className="market-ver">v{p.version}</span></div>
            <div className="market-desc">{p.description}</div>
            <Busy className="ghost-btn tool-run" busy={miBusy} onClick={() => installMarket(p.id)}>安装</Busy>
          </div>
        ))}
      </div>
    </div>
  );
}

function SkillSection() {
  const snap = useStore();
  const [open, setOpen] = useState(null);
  useEffect(() => { store.loadSkills(); }, []);
  return (
    <div>
      <div className="office-subhead">已装技能 Skills · 智能体可调用（来自 SKILL.md）</div>
      <div className="template-list">
        {(snap.skills || []).map((s) => (
          <div className="template-row" key={s.name}>
            <span className="template-copy"><strong>{s.name}</strong><small>{s.description?.slice(0, 80)}</small></span>
            <button className="link-btn" onClick={() => setOpen(open === s.name ? null : s.name)}>{open === s.name ? "收起" : "查看规程"}</button>
          </div>
        ))}
        {(snap.skills || []).length === 0 && <div className="office-empty">还没有技能。</div>}
      </div>
      {open && <div className="kb-doc" style={{ marginTop: 6 }}><pre className="kb-content">{snap.skills.find((s) => s.name === open)?.preview}</pre></div>}
      <div className="hint">技能从 userData/skills、.claude/skills、项目/skills 读取；增删请直接在这些目录放/删 SKILL.md。</div>
    </div>
  );
}

function AboutSection({ toast }) {
  const [userData, setUserData] = useState("");
  useEffect(() => { window.openmizar.invoke({ type: "getConfig" }).then((c) => setUserData(c?.userData || "")); }, []);
  const resetGuide = () => { try { localStorage.removeItem("mz_onboarded"); } catch {} window.location.reload(); };
  return (
    <div>
      <ul style={{ listStyle: "none", padding: 0, lineHeight: 2, color: "var(--text-dim)" }}>
        <li><b style={{ color: "var(--text)" }}>版本</b>　v0.1.0-test</li>
        <li><b style={{ color: "var(--text)" }}>架构</b>　Electron · 一切皆插件（model/agent/tool/memory/ui-panel）</li>
        <li><b style={{ color: "var(--text)" }}>数据目录</b>　<code style={{ fontFamily: "var(--mono)", fontSize: 12 }}>{userData}</code></li>
      </ul>
      <div className="test-row">
        <Busy className="tb" busy={false} onClick={resetGuide}>重置新手引导</Busy>
        <span className="hint">如需导出/导入插件 zip，可在「插件」分类点导出，或到插件工坊操作。</span>
      </div>
    </div>
  );
}
