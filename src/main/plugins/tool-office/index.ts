import { readFile, writeFile, mkdir, readdir, stat } from "node:fs/promises";
import { join, resolve, dirname, basename, extname } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Comment, CommentRangeStart, CommentRangeEnd, CommentReference } from "docx";
import ExcelJS from "exceljs";
import PptxGen from "pptxgenjs";
import { PDFDocument, StandardFonts, rgb, PDFFont } from "pdf-lib";
import * as mammoth from "mammoth";
import type { PluginFactory, Tool, ToolResult, ToolSpec } from "../../../shared/contracts.js";
import { recalcXlsx, evalFormula } from "../../liboffice.js";
import manifest from "./manifest.json";

/**
 * 办公文档工具 —— 真实读写/创建/编辑 Word(.docx)/Excel(.xlsx)/PPT(.pptx)/PDF(.pdf)。
 * 复用工作区路径白名单校验；产出后出现在「最近文件」并可应用内预览。
 */
export class OfficeTool implements Tool {
  constructor(private root: string, private templates: string) {}

  private safe(target: string): string {
    const p = resolve(this.root, target || "");
    if (!p.startsWith(resolve(this.root))) throw new Error("path escapes workspace");
    return p;
  }

  spec(): ToolSpec {
    return {
      type: "function",
      function: {
        name: "tool-office",
        description:
          "读写/创建办公文档。kind=docx|xlsx|pptx|pdf；op=read|create|editCell。create 返回可预览内容，写文件到工作区。",
        parameters: {
          type: "object",
          properties: {
            op: { type: "string", enum: ["read", "create", "editCell", "list"] },
            kind: { type: "string", enum: ["docx", "xlsx", "pptx", "pdf"] },
            path: { type: "string", description: "相对工作区路径（如 report.docx）" },
            content: { type: "string", description: "文档正文/文本" },
            sheetName: { type: "string" },
            header: { type: "array", items: { type: "string" }, description: "xlsx 表头" },
            rows: { type: "array", description: "xlsx 数据行（二维）" },
            slides: { type: "array", description: "pptx 页：[{title,bullets:[..]}]" },
            ref: { type: "string", description: "editCell 单元格，如 B2" },
            value: { type: "string" },
            sheet: { type: "string", description: "editCell 工作表名" },
          },
          required: ["op"],
        },
      },
    };
  }

  async run(args: Record<string, unknown>, ctx: { agentId: string; emit: (e: unknown) => void }): Promise<ToolResult> {
    const op = String(args.op ?? "");
    const kind = String(args.kind ?? "");
    const path = String(args.path ?? "");
    try {
      let r: ToolResult;
      if (op === "list") r = await this.list();
      else if (op === "read") r = await this.read(kind, path);
      else if (op === "create") r = await this.create(kind, path, args);
      else if (op === "editCell") r = await this.editCell(path, String(args.sheet ?? ""), String(args.ref ?? ""), String(args.value ?? ""));
      else if (op === "form") r = await this.pdfForm(path);
      else if (op === "fillForm") r = await this.fillPdfForm(path, (args.values as Record<string, string>) || {});
      else if (op === "recalc") r = await this.recalc(path);
      else if (op === "trackedChanges") r = await this.docxTracked(path, args);
      else if (op === "comments") r = await this.docxComments(path, args);
      else if (op === "renderTemplate") r = await this.renderTemplate(String(args.tpl ?? ""), path, (args.data as Record<string, string>) || {});
      else r = { ok: false, error: `unknown op ${op}` };
      ctx.emit({ type: "Log", agentId: ctx.agentId, stream: "stdout", text: `office.${op} ${kind || ""} ${path || ""} → ${r.ok ? "ok" : r.error}` });
      return r;
    } catch (e: any) {
      return { ok: false, error: String(e?.message ?? e) };
    }
  }

  // ---- list ----
  async list(): Promise<ToolResult> {
    try {
      const out = [];
      for (const f of await readdir(this.root, { withFileTypes: true })) {
        if (f.isFile()) out.push(f.name);
      }
      return { ok: true, data: { files: out } };
    } catch {
      return { ok: true, data: { files: [] } };
    }
  }

  // ---- read ----
  async read(kind: string, path: string): Promise<ToolResult> {
    const fp = this.safe(path);
    const ext = extname(fp).toLowerCase();
    if (ext === ".docx" || kind === "docx") {
      const { value: html } = await mammoth.convertToHtml({ path: fp });
      const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      return { ok: true, data: { kind: "docx", path, html, text } };
    }
    if (ext === ".xlsx" || kind === "xlsx") {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(fp);
      const sheets = [];
      wb.eachSheet((ws) => {
        const rows = [];
        ws.eachRow({ includeEmpty: false }, (row) => rows.push(row.values.slice(1)));
        sheets.push({ name: ws.name, rows });
      });
      return { ok: true, data: { kind: "xlsx", path, sheets } };
    }
    if (ext === ".pptx" || kind === "pptx") {
      return { ok: true, data: { kind: "pptx", path, slides: await readPptx(fp) } };
    }
    if (ext === ".pdf" || kind === "pdf") {
      const text = await readPdf(fp);
      return { ok: true, data: { kind: "pdf", path, text } };
    }
    return { ok: false, error: `unsupported kind ${kind} (${ext})` };
  }

  // ---- create ----
  async create(kind: string, path: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (!path) return { ok: false, error: "path required" };
    const fp = this.safe(path.endsWith("." + kind) ? path : `${path}.${kind}`);
    await mkdir(dirname(fp), { recursive: true });
    let preview = "";
    if (kind === "docx") {
      const buf = await createDocx(String(args.content ?? ""));
      await writeFile(fp, buf);
      const { value: html } = await mammoth.convertToHtml({ buffer: buf });
      preview = html;
    } else if (kind === "xlsx") {
      const buf = await createXlsx(args);
      await writeFile(fp, buf);
      preview = xlsxPreview(args);
    } else if (kind === "pptx") {
      const buf = await createPptx(args);
      await writeFile(fp, buf);
      preview = pptxPreview(args);
    } else if (kind === "pdf") {
      const buf = await createPdf(String(args.content ?? ""));
      await writeFile(fp, buf);
      preview = `<pre style="white-space:pre-wrap">${escapeHtml(String(args.content ?? ""))}</pre>`;
    } else return { ok: false, error: `unsupported kind ${kind}` };
    return { ok: true, data: { kind, path: basename(fp), ext: kind, preview } };
  }

  // ---- editCell (xlsx) ----
  async editCell(path: string, sheet: string, ref: string, value: string): Promise<ToolResult> {
    const fp = this.safe(path);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(fp);
    const ws = wb.getWorksheet(sheet) || wb.worksheets[0];
    if (!ws) return { ok: false, error: "sheet not found" };
    ws.getCell(ref).value = value;
    await wb.xlsx.writeFile(fp);
    return { ok: true, data: { path, sheet: ws.name, ref, value } };
  }

  /** 打开已有文件生成可渲染预览（供 openFile / 中央交付展示）。 */
  async preview(path: string): Promise<{ kind: string; html?: string; text?: string }> {
    const fp = this.safe(path);
    const ext = extname(fp).toLowerCase();
    if (ext === ".docx") {
      const { value: html } = await mammoth.convertToHtml({ path: fp });
      return { kind: "docx", html };
    }
    if (ext === ".xlsx") {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(fp);
      let h = "";
      wb.eachSheet((ws) => {
        h += `<h3>${escapeHtml(ws.name)}</h3><table><tbody>`;
        ws.eachRow({ includeEmpty: false }, (row) => {
          h += "<tr>" + row.values.slice(1).map((v) => `<td>${escapeHtml(cellText(v))}</td>`).join("") + "</tr>";
        });
        h += "</tbody></table>";
      });
      return { kind: "xlsx", html: h };
    }
    if (ext === ".pptx") {
      const slides = await readPptx(fp);
      const html = slides.map((s) => `<h3>${escapeHtml(String(s.title || ""))}</h3><ul>${s.bullets.map((b: string) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`).join("");
      return { kind: "pptx", html, slides } as any;
    }
    if (ext === ".pdf") {
      return { kind: "pdf", text: await readPdf(fp) };
    }
    return { kind: "text", text: await readFile(fp, "utf8") };
  }

  // ---- PDF 表单 ----
  async pdfForm(path: string): Promise<ToolResult> {
    const fp = this.safe(path);
    const doc = await PDFDocument.load(await readFile(fp));
    try {
      const fields = doc.getForm().getFields().map((f: any) => ({
        name: f.getName(),
        type: f.constructor.name,
        value: typeof f.getText === "function" ? f.getText() : "",
      }));
      return { ok: true, data: { kind: "pdf", path, fields } };
    } catch {
      return { ok: true, data: { kind: "pdf", path, fields: [] } };
    }
  }

  async fillPdfForm(path: string, values: Record<string, string>): Promise<ToolResult> {
    const fp = this.safe(path);
    const doc = await PDFDocument.load(await readFile(fp));
    const form = doc.getForm();
    let count = 0;
    // 先写值（顺序：先 set 值，再统一刷新外观；避免空字段布局报错）
    for (const [k, v] of Object.entries(values)) {
      try {
        const f = form.getField(k);
        if (typeof (f as any).setText === "function") { (f as any).setText(v); count++; }
        else if (typeof (f as any).select === "function") { (f as any).select(v); count++; }
      } catch {}
    }
    const hasCjk = Object.values(values).some((v) => /[一-鿿぀-ヿ가-힯]/.test(String(v)));
    if (hasCjk) {
      const cjk = await embedCjkFont(doc);
      if (cjk) { try { form.updateFieldAppearances(cjk); } catch {} }
    }
    await writeFile(fp, await doc.save({ useObjectStreams: false }));
    return { ok: true, data: { path, filled: count } };
  }

  /** 应用内富文本编辑保存：html → .docx。 */
  async saveDocxFromHtml(path: string, html: string): Promise<ToolResult> {
    const fp = this.safe(path.endsWith(".docx") ? path : `${path}.docx`);
    const { default: hd } = (await import("html-docx-js").catch(() => ({ default: null } as any))) as any;
    if (!hd) return { ok: false, error: "html-docx-js 不可用" };
    const blob = hd.asBlob(html, { margins: { top: 720, right: 720, bottom: 720, left: 720 } });
    const buf = Buffer.from(await blob.arrayBuffer());
    await writeFile(fp, buf);
    return { ok: true, data: { path: basename(fp) } };
  }

  // ---- xlsx 重算（LibreOffice 优先，轻量引擎兜底）----
  async recalc(path: string): Promise<ToolResult> {
    const fp = this.safe(path);
    const lo = await recalcXlsx(fp);
    if (lo.recalc) return { ok: true, data: { path, engine: "libreoffice", msg: lo.msg } };
    // 轻量引擎：计算各公式单元格的值供预览
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(fp);
    const cells: Record<string, string | number> = {};
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((cell) => {
      const v = cell.value;
      cells[`${cell.address.toUpperCase()}`] = v && typeof v === "object" && typeof (v as any).formula === "string" ? "=" + (v as any).formula : v as any;
    })));
    const computed: Record<string, string | number> = {};
    for (const [addr, v] of Object.entries(cells)) if (typeof v === "string" && v.startsWith("=")) computed[addr] = evalFormula(v, cells);
    return { ok: true, data: { path, engine: "sim", computed, msg: lo.msg } };
  }

  // ---- docx 原生跟踪修订（w:ins / w:del）----
  async docxTracked(path: string, args: Record<string, unknown>): Promise<ToolResult> {
    const fp = this.safe(path || "tracked.docx");
    const content = String(args.content ?? "");
    const author = String(args.author ?? "OpenMizar");
    const date = new Date().toISOString().slice(0, 10);
    let ins = 1, del = 1;
    const paras = content.split("\n").map((raw) => {
      const t = raw.trim();
      if (t.startsWith("+")) return `<w:p><w:ins w:id="${ins++}" w:author="${author}" w:date="${date}"><w:r><w:t xml:space="preserve">${esc(t.slice(1))}</w:t></w:r></w:ins></w:p>`;
      if (t.startsWith("-")) return `<w:p><w:del w:id="${del++}" w:author="${author}" w:date="${date}"><w:r><w:delText xml:space="preserve">${esc(t.slice(1))}</w:delText></w:r></w:del></w:p>`;
      return `<w:p><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
    }).join("");
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`;
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("[Content_Types].xml", CT);
    zip.file("_rels/.rels", RE);
    zip.file("word/document.xml", documentXml);
    zip.file("word/_rels/document.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>');
    const buf = await zip.generateAsync({ type: "nodebuffer" });
    await writeFile(fp, buf);
    return { ok: true, data: { kind: "docx", path: basename(fp), ext: "docx", preview: await docxPreview(buf) } };
  }

  // ---- docx 原生批注（w:comment + commentRange）----
  async docxComments(path: string, args: Record<string, unknown>): Promise<ToolResult> {
    const fp = this.safe(path || "comments.docx");
    const author = String(args.author ?? "OpenMizar");
    const line = String(args.line ?? "此处是待批注内容。");
    const cList = ((args.comments as any[]) || []).length ? (args.comments as any[]) : [{ author, text: "批注内容" }];
    const date = new Date().toISOString().slice(0, 10);
    const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"`;
    const commentsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments ${W}>${cList.map((c: any, i: number) => `<w:comment w:id="${i}" w:author="${esc(c.author || author)}" w:initials="${esc((c.author || author)[0])}" w:date="${date}"><w:p><w:r><w:t>${esc(String(c.text || ""))}</w:t></w:r></w:p></w:comment>`).join("")}</w:comments>`;
    const docBody = `<w:p><w:commentRangeStart w:id="0"/><w:r><w:t xml:space="preserve">${esc(line)}</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>`;
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${docBody}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`;
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("[Content_Types].xml", CT_COMMENTS);
    zip.file("_rels/.rels", RE);
    zip.file("word/document.xml", documentXml);
    zip.file("word/comments.xml", commentsXml);
    zip.file("word/_rels/document.xml.rels", RE_COMMENTS);
    const buf = await zip.generateAsync({ type: "nodebuffer" });
    await writeFile(fp, buf);
    return { ok: true, data: { kind: "docx", path: basename(fp), ext: "docx", preview: await docxPreview(buf) } };
  }

  // ---- office 模板引擎（占位符 {{field}} 批量生成）----
  async renderTemplate(tpl: string, path: string, data: Record<string, string>): Promise<ToolResult> {
    await this.seedTemplates();
    const base = tpl.replace(/\.(docx|xlsx|pptx)$/, "");
    const match = await findFirst([`${base}.docx`, `${base}.xlsx`, `${base}.pptx`], this.templates);
    if (!match) return { ok: false, error: `模板不存在：${tpl}` };
    const ext = extname(match);
    let preview = "";
    if (ext === ".docx") preview = await this.renderDocxTemplate(match, path, data);
    else if (ext === ".xlsx") preview = await this.renderXlsxTemplate(match, path, data);
    else if (ext === ".pptx") preview = await this.renderPptxTemplate(match, path, data);
    else return { ok: false, error: `不支持的模板类型 ${ext}` };
    return { ok: true, data: { kind: ext.slice(1), path: basename(path), ext: ext.slice(1), preview } };
  }

  private async seedTemplates() {
    await mkdir(this.templates, { recursive: true });
    const contract = join(this.templates, "contract.docx");
    const report = join(this.templates, "report.xlsx");
    const deck = join(this.templates, "deck.pptx");
    if (!(await exists(contract)))
      await writeFile(contract, await createDocx(`# 采购合同\n\n甲方：{{partyA}}\n乙方：{{partyB}}\n\n金额：{{amount}} 元\n\n合同期限：{{term}}\n\n- 付款方式：{{payment}}\n- 违约责任：{{liability}}\n`));
    if (!(await exists(report))) {
      const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("报表");
      ws.addRow(["项目", "数值", "备注"]); ws.addRow(["总销售额", "{{total}}", ""]); ws.addRow(["成本", "{{cost}}", ""]);
      ws.addRow(["利润", "=B2-B3", "公式示例"]); ws.addRow(["毛利率", "=IF(B2>0,B2-B3,0)", ""]);
      await writeFile(report, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (!(await exists(deck))) {
      const slides = [{ title: "{{title}}", bullets: ["{{point1}}", "{{point2}}", "{{point3}}"] }, { title: "{{title2}}", bullets: ["{{pointA}}", "{{pointB}}"] }];
      await writeFile(deck, await createPptx({ slides }));
    }
  }

  private async renderDocxTemplate(match: string, path: string, data: Record<string, string>): Promise<string> {
    const fp = this.safe(path.endsWith(".docx") ? path : `${path}.docx`);
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await readFile(match));
    let xml = await zip.file("word/document.xml")!.async("string");
    for (const [k, v] of Object.entries(data)) xml = xml.split(`{{${k}}}`).join(escapeXml(v));
    zip.file("word/document.xml", xml);
    await writeFile(fp, await zip.generateAsync({ type: "nodebuffer" }));
    const { value: html } = await mammoth.convertToHtml({ path: fp });
    return html;
  }

  private async renderXlsxTemplate(match: string, path: string, data: Record<string, string>): Promise<string> {
    const fp = this.safe(path.endsWith(".xlsx") ? path : `${path}.xlsx`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(match);
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((cell) => {
      const v = cell.value;
      let s: string | null = null;
      if (typeof v === "string") s = v;
      else if (v && typeof v === "object" && typeof (v as any).formula === "string") s = "=" + (v as any).formula;
      if (s === null) return;
      for (const [k, val] of Object.entries(data)) s = s.split(`{{${k}}}`).join(String(val));
      // 以 = 开头 → 真公式对象；纯数字 → 数值；否则替换为字符串
      if (/^\s*=/.test(s)) cell.value = { formula: s.trim().slice(1) };
      else if (/^[+-]?\d+(\.\d+)?$/.test(s)) cell.value = Number(s);
      else if (s !== v) cell.value = s;
    })));
    await wb.xlsx.writeFile(fp);
    return this.xlsxPreviewFromFile(fp);
  }

  private async renderPptxTemplate(match: string, path: string, data: Record<string, string>): Promise<string> {
    const fp = this.safe(path.endsWith(".pptx") ? path : `${path}.pptx`);
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await readFile(match));
    void zip;
    const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    for (const n of names) {
      let xml = await zip.file(n)!.async("string");
      for (const [k, v] of Object.entries(data)) xml = xml.split(`{{${k}}}`).join(escapeXml(v));
      zip.file(n, xml);
    }
    await writeFile(fp, await zip.generateAsync({ type: "nodebuffer" }));
    return (await this.preview(basename(fp))).html || "";
  }

  private async xlsxPreviewFromFile(path: string): Promise<string> {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path);
    let h = "";
    wb.eachSheet((ws) => { h += `<h3>${escapeHtml(ws.name)}</h3><table><tbody>`; ws.eachRow({ includeEmpty: false }, (row) => { h += "<tr>" + row.values.slice(1).map((v) => `<td>${escapeHtml(cellText(v))}</td>`).join("") + "</tr>"; }); h += "</tbody></table>"; });
    return h;
  }
}

// ---- docx ----
async function createDocx(content: string): Promise<Buffer> {
  const lines = content.split("\n");
  const children = [];
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { children.push(new Paragraph("")); continue; }
    const t = line.trim();
    if (t.startsWith("### ")) children.push(new Paragraph({ text: t.slice(4), heading: HeadingLevel.HEADING_3 }));
    else if (t.startsWith("## ")) children.push(new Paragraph({ text: t.slice(3), heading: HeadingLevel.HEADING_2 }));
    else if (t.startsWith("# ")) children.push(new Paragraph({ text: t.slice(2), heading: HeadingLevel.HEADING_1 }));
    else if (/^[-*] /.test(t)) children.push(new Paragraph({ text: t.slice(2), bullet: { level: 0 } }));
    else children.push(new Paragraph({ children: [new TextRun(t)], alignment: AlignmentType.LEFT }));
  }
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}

// ---- xlsx ----
async function createXlsx(args: Record<string, unknown>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheetName = String(args.sheetName ?? "Sheet1");
  const ws = wb.addWorksheet(sheetName);
  const header = (args.header as string[]) || [];
  const rows = (args.rows as any) || [];
  if (header.length) ws.addRow(header).font = { bold: true };
  for (const row of rows) {
    const r = Array.isArray(row) ? row : [row];
    ws.addRow(r.map((v) => (typeof v === "object" ? JSON.stringify(v) : v)));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function xlsxPreview(args: Record<string, unknown>): string {
  const header = (args.header as string[]) || [];
  const rows = (args.rows as any) || [];
  let h = "<table><thead><tr>" + header.map((c) => `<th>${escapeHtml(String(c))}</th>`).join("") + "</tr></thead><tbody>";
  for (const row of rows) {
    const cells = Array.isArray(row) ? row : [row];
    h += "<tr>" + cells.map((c) => `<td>${escapeHtml(String(c))}</td>`).join("") + "</tr>";
  }
  return h + "</tbody></table>";
}

// ---- pptx ----
async function createPptx(args: Record<string, unknown>): Promise<Buffer> {
  const pptx = new PptxGen();
  pptx.layout = "LAYOUT_16x9";
  const slides = (args.slides as any) || [];
  pptx.defineSlideMaster({ title: "MZ", background: { color: "10141c" }, objects: [] });
  slides.forEach((s: any) => {
    const slide = pptx.addSlide();
    slide.background = { color: "10141c" };
    slide.addText(s.title || "", { x: 0.5, y: 0.5, w: 9, h: 0.8, fontSize: 26, bold: true, color: "ECEFF3" });
    const bullets = (s.bullets || []).map((b: string) => ({ text: b, options: { color: "C9D1E0", fontSize: 14, bullet: true } }));
    slide.addText(bullets, { x: 0.6, y: 1.5, w: 8.8, h: 4, valign: "top" });
  });
  if (!slides.length) { const s = pptx.addSlide(); s.addText("OpenMizar", { x: 1, y: 2, w: 8, h: 1, fontSize: 40, color: "ECEFF3" }); }
  const buf = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.from(buf as Buffer);
}

function pptxPreview(args: Record<string, unknown>): string {
  const slides = (args.slides as any) || [];
  return slides.map((s: any) => `<h3>${escapeHtml(String(s.title || ""))}</h3><ul>${(s.bullets || []).map((b: string) => `<li>${escapeHtml(String(b))}</li>`).join("")}</ul>`).join("") || "<p>（空演示文稿）</p>";
}

// ---- pdf ----
async function createPdf(content: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const hasCjk = /[\u4e00-\u9fff\u3000-\u303f\u3040-\u30ff\uac00-\ud7af]/.test(content);
  let font = await doc.embedFont(StandardFonts.Helvetica);
  if (hasCjk) {
    const cjk = await embedCjkFont(doc);
    if (cjk) font = cjk;
  }
  const page = doc.addPage([612, 792]);
  const lines = content.split("\n");
  let y = 720;
  for (const raw of lines) {
    if (y < 50) { const p = doc.addPage([612, 792]); y = 720; }
    page.drawText(raw.slice(0, 120), { x: 50, y, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
    y -= 16;
  }
  return Buffer.from(await doc.save());
}

/** 优先嵌入中文字体（pdf-lib 标准字体仅支持 WinAnsi/拉丁）。找不到则回退 Helvetica。 */
async function embedCjkFont(doc: PDFDocument): Promise<PDFFont | null> {
  try { (doc as any).registerFontkit(fontkit); } catch {}
  const candidates = [
    "C:/Windows/Fonts/Deng.ttf",
    "C:/Windows/Fonts/simhei.ttf",
    "C:/Windows/Fonts/simkai.ttf",
    "C:/Windows/Fonts/simsunb.ttf",
  ];
  for (const p of candidates) {
    try {
      const bytes = await readFile(p);
      return await doc.embedFont(bytes);
    } catch {}
  }
  return null;
}

// ---- pptx read：解 zip 提 slide 文本 ----
async function readPptx(fp: string): Promise<any[]> {
  // 用 minizip 之外的轻量方式：这里用 zip 读取依赖，退化为读文件字符串
  try {
    const { default: JSZip } = await import("jszip");
    const data = await readFile(fp);
    const zip = await JSZip.loadAsync(data);
    const slides: any[] = [];
    const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    for (const n of names) {
      const xml = await zip.file(n)!.async("string");
      const texts = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]);
      slides.push({ title: texts[0] || "", bullets: texts.slice(1) });
    }
    return slides;
  } catch {
    return [];
  }
}

// ---- pdf read：pdfjs-dist legacy (Node) ----
async function readPdf(fp: string): Promise<string> {
  const mod: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = await readFile(fp);
  const doc = await mod.getDocument({ data: new Uint8Array(data) }).promise;
  let text = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    text += tc.items.map((it: any) => it.str).join(" ") + "\n";
  }
  return text;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
/** 把单元格值渲染为可读文本（公式对象 → =公式，富文本 → 合并文本，结果 → 结果）。 */
function cellText(v: any): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if (typeof v.formula === "string") return "=" + v.formula;
    if (typeof v.result !== "undefined") return String(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((r: any) => r.text ?? "").join("");
  }
  return String(v);
}
function escapeXml(s: string): string {
  return escapeHtml(s).replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
async function exists(p: string): Promise<boolean> {
  try { await stat(p); return true; } catch { return false; }
}
async function findFirst(names: string[], dir: string): Promise<string | null> {
  for (const n of names) {
    const p = join(dir, n);
    if (await exists(p)) return p;
  }
  return null;
}
const esc = (s: string) => escapeXml(s);
const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
const RE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const CT_COMMENTS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>`;
const RE_COMMENTS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rIdC" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>`;
async function docxPreview(buf: Buffer): Promise<string> {
  try { const { value } = await mammoth.convertToHtml({ buffer: buf }); return value; } catch { return "<p>(预览不可用)</p>"; }
}

export const factory: PluginFactory = {
  manifest: manifest as unknown as PluginFactory["manifest"],
  create(ctx) {
    const cfg = ctx.config() || {};
    // 项目工作区优先；模板全局共享
    const userData = (cfg["userData"] as string) || process.cwd();
    const root = (cfg["workspaceDir"] as string) || join(userData, "workspace");
    return new OfficeTool(root, join(userData, "templates"));
  },
};
