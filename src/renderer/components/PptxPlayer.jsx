import { useEffect, useRef, useState } from "react";

/** PPT 展示：优先 true 像素级（pdfBase64，pdfjs 渲染）；否则近似 graphic 页。 */
export default function PptxPlayer({ slides, pdfBase64 }) {
  const [i, setI] = useState(0);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [n, setN] = useState((slides && slides.length) || 0);
  const canvasRef = useRef(null);

  useEffect(() => {
    let alive = true;
    if (pdfBase64) {
      (async () => {
        try {
          const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
          const bin = atob(pdfBase64);
          const arr = new Uint8Array(bin.length);
          for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
          const doc = await pdfjs.getDocument({ data: arr }).promise;
          if (alive) { setPdfDoc(doc); setN(doc.numPages); }
        } catch { /* 回退近似 */ }
      })();
    }
    return () => { alive = false; };
  }, [pdfBase64]);

  useEffect(() => {
    if (pdfDoc && canvasRef.current) {
      (async () => {
        try {
          const page = await pdfDoc.getPage(i + 1);
          const vp = page.getViewport({ scale: 2 });
          const c = canvasRef.current;
          c.width = vp.width; c.height = vp.height;
          await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        } catch {}
      })();
    }
  }, [pdfDoc, i]);

  const s = (slides && slides[i]) || { title: "", bullets: [] };
  const exportPng = () => {
    const c = canvasRef.current; if (!c) return;
    const a = document.createElement("a"); a.href = c.toDataURL("image/png"); a.download = `slide-${i + 1}.png`; a.click();
  };

  if (pdfDoc) {
    return (
      <div className="pptx-player">
        <div className="pptx-stage" style={{ overflow: "auto" }}><canvas ref={canvasRef} /></div>
        <div className="pptx-nav">
          <button disabled={i <= 0} onClick={() => setI(i - 1)}>上一页</button>
          <span className="pptx-count">{i + 1} / {n}</span>
          <button disabled={i >= n - 1} onClick={() => setI(i + 1)}>下一页</button>
          <button className="pptx-export" onClick={exportPng}>导出 PNG</button>
        </div>
        <div className="file-note">像素级还原（LibreOffice → PDF）</div>
      </div>
    );
  }

  return (
    <div className="pptx-player">
      <div className="pptx-stage" style={{ aspectRatio: "16/9" }}>
        <div className="pptx-title">{s.title || "（无标题）"}</div>
        <ul className="pptx-bullets">{(s.bullets || []).map((b, k) => <li key={k}>{b}</li>)}</ul>
      </div>
      <div className="pptx-nav">
        <button disabled={i <= 0} onClick={() => setI(i - 1)}>上一页</button>
        <span className="pptx-count">{i + 1} / {Math.max(1, n || 1)}</span>
        <button disabled={i >= (n || 1) - 1} onClick={() => setI(i + 1)}>下一页</button>
      </div>
    </div>
  );
}
