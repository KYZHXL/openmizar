import { useEffect, useState } from "react";
import { Icon } from "../../shared/ui.jsx";
import { useToast, useBusy, Busy, Spinner } from "../../shared/fx.jsx";
import { store, useStore } from "../../state/store";
import DocxEditor from "../../components/DocxEditor.jsx";
import PptxPlayer from "../../components/PptxPlayer.jsx";
import { useContextMenu, useTooltip } from "../../shared/interaction.jsx";

export const manifest = {
  id: "@openmizar/ui-panel-files",
  name: "文件",
  version: "0.1.0",
  category: "ui-panel",
  description: "工作区文件：真实读写/编辑/预览 Word/Excel/PPT/PDF，填表单、重算公式。",
  panel: { mount: "files", title: "文件", icon: "folder", order: 5 },
};

const TONE = { docx: "word", xlsx: "sheet", pptx: "blue", pdf: "pdf", md: "word", txt: "word", py: "green" };
const ext = (n) => (n.split(".").pop() || "").toLowerCase();

export default function FilesPanel() {
  const snap = useStore();
  const [active, setActive] = useState(null);
  const [filter, setFilter] = useState("");
  const [editHtml, setEditHtml] = useState(null);
  const [fields, setFields] = useState([]);
  const [recalc, setRecalc] = useState(null);
  const [ocrText, setOcrText] = useState("");
  const [ocring, setOcring] = useState(false);
  const [pdfBase64, setPdfBase64] = useState(null);
  const [note, setNote] = useState("");
  const menu = useContextMenu();
  const tip = useTooltip();
  const toast = useToast();
  const busyOpen = useBusy();
  const busyRender = useBusy();
  const busyComment = useBusy();
  const busyTrack = useBusy();
  const busyTpl = useBusy();
  useEffect(() => { store.loadFiles(); }, []);

  // 消费「在文件面板打开」请求（recent-file / 代码生成跳转）
  useEffect(() => {
    if (snap.pendingFile) {
      const name = snap.pendingFile;
      store.clearRequestedFile();
      open(name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.pendingFile]);

  const files = snap.files || [];
  const listed = filter ? files.filter((f) => f.name.toLowerCase().includes(filter.toLowerCase())) : files;

  const open = (name) => busyOpen.run(async () => {
    try {
      const r = await store.openFile(name);
      let f = [];
      if (r.kind === "pdf") f = (await store.listPdfForm(name))?.data?.fields || [];
      setActive({ name, ...r });
      setFields(f); setEditHtml(null); setRecalc(null); setOcrText(""); setPdfBase64(null); setNote("");
    } catch (e) {
      toast(`打开失败：${String(e.message || e)}`, "err");
    }
  });

  const doOcr = async () => {
    setOcring(true); setNote("");
    try {
      const r = await store.ocrRecognize(active.name);
      if (r.ok) { setOcrText(r.text); setNote(`OCR 置信度 ${r.confidence ?? 0}%`); toast("OCR 提取完成"); }
      else { setNote(r.error || "OCR 失败"); toast(r.error || "OCR 失败", "err"); }
    } catch (e) {
      setNote(String(e.message || e));
      toast(String(e.message || e), "err");
    } finally {
      setOcring(false);
    }
  };
  const doPptxRender = () => busyRender.run(async () => {
    setNote("正在用 LibreOffice 逐像素渲染…");
    try {
      const r = await store.renderPptxPages(active.name);
      if (r.ok && r.pdfBase64) { setPdfBase64(r.pdfBase64); setNote(""); toast("像素级渲染完成"); }
      else { setNote(r.msg || "无法像素级渲染（需 LibreOffice），已用近似"); toast(r.msg || "无法像素级渲染（需 LibreOffice），已用近似", "err"); }
    } catch (e) { setNote(String(e.message || e)); toast(String(e.message || e), "err"); }
  });
  const doComment = () => busyComment.run(async () => {
    try {
      const base = active.name.replace(/\.\w+$/, "");
      await store.docxComments(`${base}-commented.docx`, [{ author: "OpenMizar", text: `批注：请确认 ${base} 中相关内容。` }]);
      setNote(`已生成 ${base}-commented.docx（含真实 OOXML 批注）`);
      toast("已生成批注副本");
    } catch (e) { setNote(String(e.message || e)); toast(`批注失败：${String(e.message || e)}`, "err"); }
  });
  const doTrack = () => busyTrack.run(async () => {
    try {
      const base = active.name.replace(/\.\w+$/, "");
      await store.docxTrackChanges(`${base}-tracked.docx`, `将这一行修改如下：\n+新增的一行修订内容\n-被删除的旧内容\n其余正文保持。`);
      setNote(`已生成 ${base}-tracked.docx（含 w:ins/w:del 原生跟踪修订）`);
      toast("已生成修订副本");
    } catch (e) { setNote(String(e.message || e)); toast(`修订失败：${String(e.message || e)}`, "err"); }
  });

  const doRecalc = async () => {
    setRecalc({ busy: true });
    try {
      const r = await store.recalcXlsx(active.name);
      setRecalc({ ...r, busy: false });
      toast(r?.msg || "公式重算完成");
      open(active.name);
    } catch (e) {
      setRecalc({ busy: false });
      toast(`重算失败：${String(e.message || e)}`, "err");
    }
  };

  const doDelete = async (name) => {
    const wasActive = active?.name === name;
    try {
      await store.delFile(name);
      if (wasActive) setActive(null);
      setNote(`已删除 ${name}`);
      toast(`已删除 ${name}`);
    } catch (e) {
      toast(`删除失败：${String(e.message || e)}`, "err");
    }
  };

  const doTemplate = () => busyTpl.run(async () => {
    try {
      const isXlsx = active.name.endsWith(".xlsx");
      const tpl = /合同/.test(active.name) ? "contract" : isXlsx ? "report" : "contract";
      const data = {
        partyA: "甲方公司", partyB: "乙方公司", amount: "100000", term: "一年", payment: "月结", liability: "违约金 10%",
        title: "数据报表", total: "50000", cost: "30000", point1: "要点一", point2: "要点二", point3: "要点三", title2: "后续", pointA: "甲", pointB: "乙",
      };
      await store.renderTemplate(tpl, active.name.replace(/\.\w+$/, "") + "-filled", data);
      store.loadFiles();
      setRecalc({ msg: `已按模板生成 ${active.name.replace(/\.\w+$/, "")}-filled.${isXlsx ? "xlsx" : "docx"}` });
      toast("已按模板生成文件");
    } catch (e) {
      toast(`套用模板失败：${String(e.message || e)}`, "err");
    }
  });

  return (
    <div className="office files-view">
      <div className="office-head">
        <h2 className="office-title">文件</h2>
        <label className="workspace-search"><Icon.search /><input placeholder="筛选文件…" value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
      </div>

      <div className="files-grid">
        <div className="files-list">
          {listed.length ? listed.map((f) => (
            <button
              className={`file-row${active?.name === f.name ? " active" : ""}`}
              key={f.name}
              disabled={busyOpen.busy}
              onClick={() => open(f.name)}
              onMouseEnter={(e) => tip.show(e, <FileTip f={f} />)}
              onMouseLeave={tip.hide}
              onContextMenu={(e) => menu.open(e, [
                { icon: <Icon.document />, label: "打开预览", hint: "单击", onClick: () => open(f.name) },
                "-",
                { icon: <Icon.alert />, label: "删除文件", hint: "工作区", danger: true, onClick: () => doDelete(f.name) },
              ])}
            >
              <span className={`file-type ${TONE[ext(f.name)] || "word"}`}>{ext(f.name).toUpperCase().slice(0, 1)}</span>
              <span className="file-row-name">{f.name}</span>
              <span className="file-row-size">{fmtSize(f.size)}</span>
            </button>
          )) : <div className="office-empty">工作区暂无文件。</div>}
        </div>

        <div className="file-preview">
          {!active ? <div className="file-preview-empty">← 点击左侧文件预览</div> : (
            <>
              <div className="file-preview-head">
                <span className={`file-type ${TONE[ext(active.name)] || "word"}`}>{ext(active.name).toUpperCase().slice(0, 1)}</span>
                <span className="file-preview-name">{active.name}</span>
                {busyOpen.busy && <Spinner />}
                <span className="file-preview-kind">{active.kind}</span>
                <span className="spacer" />
                {["png", "jpg", "jpeg", "gif", "pdf"].includes(ext(active.name)) && <button className="tb ocr" onClick={doOcr} disabled={ocring}>{ocring ? "识别中…" : "OCR 提取"}</button>}
                {active.kind === "docx" && <button className="tb edit" onClick={() => setEditHtml(active.html || "")}>编辑</button>}
                {active.kind === "docx" && <Busy busy={busyComment.busy} className="tb" onClick={doComment}>批注</Busy>}
                {active.kind === "docx" && <Busy busy={busyTrack.busy} className="tb" onClick={doTrack}>修订</Busy>}
                {active.kind === "xlsx" && <button className="tb recalc" onClick={doRecalc} disabled={recalc?.busy}>{recalc?.busy ? "重算中…" : "重算公式"}</button>}
                {active.kind === "pptx" && <Busy busy={busyRender.busy} className="tb" onClick={doPptxRender}>像素级渲染</Busy>}
                {active.kind === "docx" && <Busy busy={busyTpl.busy} className="tb tpl" onClick={doTemplate}>套用模板</Busy>}
              </div>
              {note && <div className="file-note">{note}</div>}
              {recalc?.msg && <div className="file-note">{recalc.msg}</div>}
              {ocrText && <textarea className="ocr-out" rows={6} readOnly value={ocrText} />}
              {active.kind === "docx" && editHtml !== null ? (
                <DocxEditor
                  html={editHtml}
                  onSave={async (html) => {
                    try {
                      await store.saveDocxEdits(active.name, html);
                      setEditHtml(null);
                      open(active.name);
                      toast("文档已保存");
                    } catch (e) { toast(`保存失败：${String(e.message || e)}`, "err"); }
                  }}
                  onCancel={() => setEditHtml(null)}
                />
              ) : active.kind === "pptx" && active.slides ? (
                <PptxPlayer slides={active.slides} pdfBase64={pdfBase64} />
              ) : active.kind === "pdf" && fields.length ? (
                <PdfForm fields={fields} onFill={async (values) => {
                  try {
                    await store.fillPdfForm(active.name, values);
                    open(active.name);
                    toast("PDF 表单已填写并保存");
                  } catch (e) { toast(`填写失败：${String(e.message || e)}`, "err"); }
                }} />
              ) : active.html ? (
                <div className="office-preview" dangerouslySetInnerHTML={{ __html: active.html }} />
              ) : (
                <pre style={{ whiteSpace: "pre-wrap" }}>{active.text || "(无内容)"}</pre>
              )}
            </>
          )}
        </div>
      </div>
      {menu.menuEl}
      {tip.tipEl}
    </div>
  );
}

function FileTip({ f }) {
  return (
    <div>
      <div className="tip-title">{f.name}</div>
      <div className="tip-row"><span className="tip-k">大小</span><b>{fmtSize(f.size)}</b></div>
      <div className="tip-row faint"><span className="tip-k">修改</span>{new Date(f.mtime).toLocaleString()}</div>
      <div className="tip-row faint"><span className="tip-k">类型</span>{ext(f.name).toUpperCase() || "文件"}</div>
    </div>
  );
}

function PdfForm({ fields, onFill }) {
  const { busy, run } = useBusy();
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.name, f.value || ""])));
  return (
    <div className="pdf-form">
      {fields.map((f) => (
        <label className="field" key={f.name}>
          <span>{f.name}</span>
          <input value={values[f.name] || ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
        </label>
      ))}
      <Busy busy={busy} className="send-btn" onClick={() => run(() => onFill(values))}><Icon.check style={{ width: 14, height: 14 }} /> 填写并保存</Busy>
    </div>
  );
}

function fmtSize(n) {
  if (n > 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + " MB";
  if (n > 1024) return Math.round(n / 1024) + " KB";
  return n + " B";
}
