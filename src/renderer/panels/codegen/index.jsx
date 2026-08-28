import { useState } from "react";
import { Icon } from "../../shared/ui.jsx";
import { store, useStore } from "../../state/store";
import { useToast, useBusy, Busy, Spinner } from "../../shared/fx.jsx";

export const manifest = {
  id: "@openmizar/ui-panel-codegen",
  name: "代码生成",
  version: "0.1.0",
  category: "ui-panel",
  description: "专属代码生成：描述需求→生成可运行代码→写入工作区→复制/运行/打开。",
  panel: { mount: "codegen", title: "代码生成", icon: "code", order: 7 },
};

const LANGS = [
  { id: "python", label: "Python", ext: "py" },
  { id: "javascript", label: "JavaScript", ext: "js" },
  { id: "typescript", label: "TypeScript", ext: "ts" },
  { id: "shell", label: "Shell", ext: "sh" },
  { id: "sql", label: "SQL", ext: "sql" },
];

export default function CodeGenPanel({ onNavigate }) {
  const snap = useStore();
  const [req, setReq] = useState("");
  const [lang, setLang] = useState("python");
  const [result, setResult] = useState(null);
  const [runOut, setRunOut] = useState(null);
  const toast = useToast();
  const { busy: genBusy, run: runGen } = useBusy(600);
  const { busy: runBusy, run: runRun } = useBusy();

  const generate = () => {
    const r = req.trim();
    if (!r) { toast("请先描述要生成的代码", "err"); return; }
    setResult(null); setRunOut(null);
    runGen(async () => {
      try {
        const res = await store.generateCode(r, lang);
        if (res.ok) { setResult(res); toast(`已生成 ${res.file}`); }
        else { setRunOut(null); toast(res.error || "生成失败", "err"); }
      } catch (e) { toast(String(e.message || e), "err"); }
    });
  };

  const copyCode = async () => {
    if (!result?.code) return;
    try { await navigator.clipboard.writeText(result.code); toast("代码已复制"); }
    catch (e) { toast("复制失败：" + String(e.message || e), "err"); }
  };

  const runCode = () => {
    if (!result?.file) return;
    setRunOut(null);
    runRun(async () => {
      const r = await store.runCode(result.file);
      setRunOut(r);
      if (!r.ok) toast(r.msg || "运行失败", "err");
      else toast("运行完成");
    });
  };

  const openInFiles = () => { if (result?.file) { store.requestOpenFile(result.file); onNavigate?.("files"); } };

  return (
    <div className="office codegen">
      <div className="office-head">
        <h2 className="office-title">代码生成</h2>
        <span className="office-subhead" style={{ margin: 0 }}>描述需求 → 生成可运行代码 → 落地到工作区</span>
      </div>

      <div className="cg-lang">
        {LANGS.map((l) => (
          <button key={l.id} className={`pw-cat${lang === l.id ? " active" : ""}`} onClick={() => setLang(l.id)}>{l.label}</button>
        ))}
      </div>
      <textarea className="kb-input cg-input" rows={3} placeholder="描述你要的代码，如：写一个读取 CSV 并统计每列平均值的 Python 函数" value={req} onChange={(e) => setReq(e.target.value)} />
      <div className="cg-actions">
        <Busy className="send-btn" busy={genBusy} onClick={generate}><Icon.code style={{ width: 14, height: 14 }} /> {genBusy ? "生成中…" : "生成代码"}</Busy>
        <button className="tb" onClick={copyCode} disabled={!result?.code}>复制</button>
        <button className="tb" onClick={openInFiles} disabled={!result?.file}>在文件面板打开</button>
        <button className="tb" onClick={runCode} disabled={!result?.file || !/\.(js|py)$/.test(result?.file || "")}>{runBusy ? "运行中…" : "运行"}</button>
      </div>

      {genBusy && <div className="cg-busy"><Spinner /> 正在生成代码…</div>}

      {result && (
        <div className="cg-result">
          <div className="cg-result-head">
            <span className={`file-type word`}>{result.ext?.toUpperCase()}</span>
            <span className="cg-file">{result.file}</span>
            {result.fallback && <span className="cg-fallback">离线脚手架</span>}
            <span className="spacer" />
            <span className="office-subhead" style={{ margin: 0 }}>{result.lang}</span>
          </div>
          <pre className="cg-code">{result.code}</pre>
        </div>
      )}

      {(runOut || runBusy) && (
        <div className="cg-run">
          <div className="office-subhead">运行输出</div>
          <pre className="cg-runout">{runBusy ? "运行中…" : (runOut?.output || runOut?.msg || "(无输出)")}</pre>
        </div>
      )}
    </div>
  );
}
