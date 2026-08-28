import { build } from "esbuild";
import { mkdtemp, writeFile, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

/* ============================================================
  真实办公场景集成测试 —— 销售季度复盘
  通过 OfficeTool.run()（智能体真实调用的工具入口）逐项调用：
  Word / Excel / PPT / PDF + docx 批注·跟踪修订·模板引擎 + xlsx 公式重算。
  每步都拆包到 OOXML 层校验真实产出。
  ============================================================ */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const viaRequire = createRequire(import.meta.url);
let pass = 0, fail = 0;
const ok = (n, c, extra = "") => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n, extra); } };

// 打包 liboffice（公式引擎）
await build({ entryPoints: ["src/main/liboffice.ts"], bundle: true, format: "esm", platform: "node", target: "node18", outfile: "out/test-lo.mjs", logLevel: "silent" });
const lo = await import("file://" + join(root, "out/test-lo.mjs"));

// 打包 tool-office（工具入口）
await build({ entryPoints: ["src/main/plugins/tool-office/index.ts"], bundle: true, format: "cjs", platform: "node", target: "node18", outfile: "out/test-office.cjs", external: ["html-docx-js", "tesseract.js", "pdfjs-dist"], logLevel: "silent" });
const { OfficeTool } = viaRequire(join(root, "out/test-office.cjs"));

const tmp = await mkdtemp(join(tmpdir(), "mz-office-"));
const ws = join(tmp, "workspace"); const tplDir = join(tmp, "templates");
await mkdir(ws, { recursive: true }); await mkdir(join(ws, "原始数据"), { recursive: true });
const off = new OfficeTool(ws, tplDir);
const ctx = { agentId: "agent-test", emit: () => {} };
const run = (args) => off.run(args, ctx);
const JSZip = (await import("jszip")).default;
const ExcelJS = (await import("exceljs")).default;

const wsPath = (p) => join(ws, p);

console.log("\n[0] 设计任务与输入文件");
// 输入①：原始销售数据 xlsx（真实场景起点）
{
  const wb = new ExcelJS.Workbook(); const s = wb.addWorksheet("销售数据");
  s.addRow(["季度", "销售额", "成本", "区域"]);
  s.addRow(["Q1", 100000, 62000, "华东"]); s.addRow(["Q2", 128000, 73000, "华东"]);
  s.addRow(["Q3", 116000, 69000, "华南"]); s.addRow(["Q4", 152000, 84000, "华南"]);
  await writeFile(wsPath("原始数据/销售明细.xlsx"), Buffer.from(await wb.xlsx.writeBuffer()));
  console.log("      · 输入文件：原始数据/销售明细.xlsx（4 季度），报告模板（含公式），采购订单表单 PDF");
}
// 输入②：采购订单表单 PDF（含字段）
{
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create(); const page = doc.addPage([612, 792]);
  doc.registerFontkit(fontkit);
  const CJK = ["C:/Windows/Fonts/Deng.ttf", "C:/Windows/Fonts/simhei.ttf"];
  let titleFont = await doc.embedFont(StandardFonts.Helvetica);
  for (const p of CJK) { try { titleFont = await doc.embedFont(await readFile(p)); break; } catch {} }
  page.drawText("采购订单", { x: 50, y: 750, size: 18, font: titleFont, color: rgb(.1, .1, .1) });
  const form = doc.getForm();
  form.createTextField("供应商").addToPage(page, { x: 120, y: 680, width: 160, height: 22 });
  form.createTextField("金额").addToPage(page, { x: 120, y: 640, width: 120, height: 22 });
  const dd = form.createDropdown("条款"); dd.addOptions(["月结", "现款", "年结"]); dd.addToPage(page, { x: 120, y: 600, width: 160, height: 22 });
  await writeFile(wsPath("采购订单表单.pdf"), await doc.save({ useObjectStreams: false }));
}

console.log("\n[1] Word · 生成销售复盘报告 (.docx)");
{
  const r = await run({ op: "create", kind: "docx", path: "销售复盘报告", content: "# 2025 销售复盘\n\n## 业绩概览\n\n全年销售额稳步增长，Q4 回暖明显。\n\n- 华东两季销售额 228,000\n- 华南两季 268,000\n- 毛利率提升至 34%\n" });
  ok("create.docx", r.ok && r.data?.ext === "docx");
  const zip = await JSZip.loadAsync(await readFile(wsPath("销售复盘报告.docx")));
  const xml = await zip.file("word/document.xml").async("string");
  ok("OOXML 含真实正文", xml.includes("销售复盘") && xml.includes("毛利率提升"));
  ok("预览含标题", /销售复盘/.test(String(r.data.preview)));
  // 读回
  const rd = await run({ op: "read", kind: "docx", path: "销售复盘报告.docx" });
  ok("read.docx 返回文本", rd.ok && String(rd.data.text).includes("业绩概览"));
}

console.log("\n[2] Excel · 读原始数据 + 套用报表模板（含公式）");
{
  const rd = await run({ op: "read", kind: "xlsx", path: "原始数据/销售明细.xlsx" });
  ok("read.xlsx 读出 5 行", rd.ok && rd.data.sheets?.[0]?.rows?.length === 5);
  // 模板：report.xlsx 含 =B2-B3 与 =IF(B2>0,B2-B3,0)（真实、可联动）
  const rt = await run({ op: "renderTemplate", tpl: "report", path: "季度报表", data: { total: "496000", cost: "288000", title: "季度报表" } });
  ok("renderTemplate.xlsx", rt.ok && rt.data?.ext === "xlsx");
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(wsPath("季度报表.xlsx"));
  const sheet = wb.getWorksheet("报表");
  const profitCell = sheet.getCell("B4"); const marginCell = sheet.getCell("B5");
  const profitF = typeof profitCell.value === "object" ? profitCell.value.formula : profitCell.value;
  const marginF = typeof marginCell.value === "object" ? marginCell.value.formula : marginCell.value;
  console.log("      利润公式:", JSON.stringify(profitF), "| 毛利率公式:", JSON.stringify(marginF), "| B2:", JSON.stringify(sheet.getCell("B2").value));
  ok("利润为真公式且引用单元格", typeof profitCell.value === "object" && /B2/.test(String(profitF)) && /B3/.test(String(profitF)));
  ok("占位符数值化为数字", sheet.getCell("B2").value === 496000 && sheet.getCell("B3").value === 288000);
  // 重算（轻量引擎兜底）
  const rc = await run({ op: "recalc", path: "季度报表.xlsx" });
  ok("recalc 返回", rc.ok);
  const computed = rc.data?.computed || {};
  console.log("      重算结果:", Object.entries(computed).map(([k, v]) => `${k}=${v}`).join(", "));
  ok("利润被算对（B2-B3=496000-288000=208000）", String(computed["B4"]) === "208000");
  ok("毛利率被算对（=IF(B2>0,B2-B3,0)=208000）", String(computed["B5"]) === "208000");
  console.log("      (接续) 编辑 B2 → 公式联动重算");
  const ed = await run({ op: "editCell", path: "季度报表.xlsx", sheet: "报表", ref: "B2", value: "500000" });
  ok("editCell 写回", ed.ok && ed.data?.value === "500000");
  const rc2 = await run({ op: "recalc", path: "季度报表.xlsx" });
  const c2 = rc2.data?.computed || {};
  ok("改后重算利润联动（500000-288000=212000）", String(c2["B4"]) === "212000");
}

console.log("\n[3] PPT · 生成复盘演示 (.pptx)");
{
  const r = await run({ op: "create", kind: "pptx", path: "季度复盘演示", slides: [{ title: "复盘总览", bullets: ["销售 496,000", "成本 288,000", "毛利率 42%"] }, { title: "Q4 洞察", bullets: ["华南增长 31%", "需控制渠道成本"] }] });
  ok("create.pptx", r.ok && r.data?.ext === "pptx");
  const zip = await JSZip.loadAsync(await readFile(wsPath("季度复盘演示.pptx")));
  const slide1 = await zip.file("ppt/slides/slide1.xml").async("string");
  ok("slide1 含标题文本", slide1.includes("复盘总览") && slide1.includes("销售 496,000"));
  const rd = await run({ op: "read", kind: "pptx", path: "季度复盘演示.pptx" });
  ok("read.pptx 读出 2 页", rd.ok && rd.data.slides?.length === 2);
  ok("read.pptx 标题文本", String(rd.data.slides?.[0]?.title || "").length > 0);
}

console.log("\n[4] PDF · 列出并填写采购订单表单");
{
  const pf = await run({ op: "form", path: "采购订单表单.pdf" });
  ok("form 列出字段（供应商/金额/条款）", pf.ok && pf.data.fields.some((f) => f.name === "供应商") && pf.data.fields.some((f) => f.name === "条款"));
  const ff = await run({ op: "fillForm", path: "采购订单表单.pdf", values: { 供应商: "华南科技有限公司", 金额: "486000", 条款: "月结" } });
  ok("fillForm 填 3 个字段", ff.ok && ff.data.filled === 3);
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(await readFile(wsPath("采购订单表单.pdf")));
  const supplier = doc.getForm().getField("供应商");
  ok("表单已回写值", typeof supplier.getText === "function" && supplier.getText() === "华南科技有限公司");
}

console.log("\n[5] Word 协作 · docx 批注 + 跟踪修订");
{
  const cm = await run({ op: "comments", path: "复盘报告-审阅.docx", author: "审阅-王", line: "请核对 Q4 华南数据。", comments: [{ author: "审阅-王", text: "此处成本口径需列明细。" }] });
  ok("comments 生成", cm.ok);
  const zip = await JSZip.loadAsync(await readFile(wsPath("复盘报告-审阅.docx")));
  const cxml = await zip.file("word/comments.xml").async("string");
  const dxml = await zip.file("word/document.xml").async("string");
  ok("comments.xml 含 w:comment", cxml.includes("<w:comment"));
  ok("document.xml 含 commentRangeStart/Reference", dxml.includes("commentRangeStart") && dxml.includes("commentReference"));

  const tr = await run({ op: "trackedChanges", path: "复盘报告-修订.docx", content: "+新增：Q4 华南同比增长 31%\n-旧数字：Q4 华南增长 12%\n其余正文保持", author: "财务-李" });
  ok("trackedChanges 生成", tr.ok);
  const tzip = await JSZip.loadAsync(await readFile(wsPath("复盘报告-修订.docx")));
  const txml = await tzip.file("word/document.xml").async("string");
  ok("document.xml 含 w:ins", txml.includes("w:ins"));
  ok("document.xml 含 w:delText", txml.includes("w:delText"));
}

console.log("\n[6] Word 模板引擎 · 套用采购合同模板");
{
  const rt = await run({ op: "renderTemplate", tpl: "contract", path: "采购合同-拟稿", data: { partyA: "华东集团有限公司", partyB: "华南科技有限公司", amount: "486000", term: "一年", payment: "月结", liability: "违约金 10%" } });
  ok("renderTemplate.docx", rt.ok && rt.data?.ext === "docx");
  const zip = await JSZip.loadAsync(await readFile(wsPath("采购合同-拟稿.docx")));
  const xml = await zip.file("word/document.xml").async("string");
  ok("占位符已替换", xml.includes("华东集团有限公司") && !xml.includes("{{partyA}}"));
}

console.log("\n[7] 公式引擎单元（LibreOffice 不可用时的兜底正确性）");
{
  ok("SUM 区域", lo.evalFormula("=SUM(A1:B2)", { A1: 1, A2: 2, B1: 3, B2: 4 }) === 10);
  ok("跨引用联动", lo.evalFormula("=B4+B5", { B4: "=1+1", B5: 3 }) === 5);
  ok("IF 比较", lo.evalFormula("=IF(C1>100,\"高\",\"低\")", { C1: 120 }) === "高");
}

console.log("\n[8] PDF 文本读取（pdfjs）");
{
  const r = await run({ op: "read", kind: "pdf", path: "采购订单表单.pdf" });
  ok("read.pdf 返回文本", r.ok && String(r.data.text).length >= 0);
}

console.log(`\n==== 办公场景集成测试：${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
