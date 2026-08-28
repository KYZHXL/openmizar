import { build } from "esbuild";
import { mkdtemp, writeFile, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const viaRequire = createRequire(import.meta.url);
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log("  ✓", name); } else { fail++; console.log("  ✗", name); } };
const eq = (name, a, b) => ok(`${name} (${a})`, a === b);

// 打包 liboffice（公式引擎）
await build({ entryPoints: ["src/main/liboffice.ts"], bundle: true, format: "esm", platform: "node", target: "node18", outfile: "out/test-lo.mjs", logLevel: "silent" });
const lo = await import("file://" + join(root, "out/test-lo.mjs"));

console.log("[公式引擎]");
eq("SUM", lo.evalFormula("=SUM(1,2,3)", {}), 6);
eq("A1+B1", lo.evalFormula("=A1+B1", { A1: 10, B1: 5 }), 15);
eq("range", lo.evalFormula("=SUM(A1:B2)", { A1: 1, A2: 2, B1: 3, B2: 4 }), 10);
eq("AVERAGE", lo.evalFormula("=AVERAGE(2,4,6)", {}), 4);
eq("IF-true", lo.evalFormula("=IF(A1>5,100,0)", { A1: 7 }), 100);
eq("mul", lo.evalFormula("=2*(3+4)", {}), 14);

// 打包 tool-office
await build({ entryPoints: ["src/main/plugins/tool-office/index.ts"], bundle: true, format: "cjs", platform: "node", target: "node18", outfile: "out/test-office.cjs", external: ["html-docx-js", "tesseract.js", "pdfjs-dist"], logLevel: "silent" });
const { OfficeTool } = viaRequire(join(root, "out/test-office.cjs"));

const tmp = await mkdtemp(join(tmpdir(), "mz-test-"));
const ws = join(tmp, "workspace");
const tplDir = join(tmp, "templates");
await mkdir(ws, { recursive: true });
const off = new OfficeTool(ws, tplDir);

console.log("[docx 原生批注/修订]");
const JSZip = (await import("jszip")).default;
const csv = String;
const tr = await off.docxTracked("tracked.docx", { content: "+新增行\n-删除行\n正文" });
ok("tracked 返回 ok", tr.ok);
const trZip = await JSZip.loadAsync(await readFile(join(ws, "tracked.docx")));
const trXml = await trZip.file("word/document.xml").async("string");
ok("document.xml 含 w:ins", trXml.includes("w:ins"));
ok("document.xml 含 w:delText", trXml.includes("w:delText"));

const cm = await off.docxComments("comments.docx", { author: "OpenMizar", line: "待批注", comments: [{ author: "审阅", text: "这点要改" }] });
ok("comments 返回 ok", cm.ok);
const cmZip = await JSZip.loadAsync(await readFile(join(ws, "comments.docx")));
const cmXml = await cmZip.file("word/comments.xml").async("string");
const cmDoc = await cmZip.file("word/document.xml").async("string");
ok("comments.xml 含 w:comment", cmXml.includes("<w:comment"));
ok("document.xml 含 commentReference", cmDoc.includes("commentReference"));

console.log("[office 模板引擎]");
const rt = await off.renderTemplate("contract", "contract-out.docx", { partyA: "甲方", partyB: "乙方", amount: "9", term: "一年", payment: "月结", liability: "10%" });
ok("模板渲染返回 ok", rt.ok);
const tZip = await JSZip.loadAsync(await readFile(join(ws, "contract-out.docx")));
const tXml = await tZip.file("word/document.xml").async("string");
ok("模板替换生效", tXml.includes("甲方") && !tXml.includes("{{partyA}}"));
// xlsx 模板
const rx = await off.renderTemplate("report", "report-out.xlsx", { total: "5", cost: "3", title: "报表" });
ok("xlsx 模板渲染返回 ok", rx.ok);

console.log("[PDF 表单]");
const { PDFDocument } = await import("pdf-lib");
// 建一个带 Name 文本字段的表单 pdf
const pdoc = await PDFDocument.create();
const pform = pdoc.getForm(); const name = pform.createTextField("Name"); name.setText("空"); pdoc.addPage([612, 792]);
await writeFile(join(ws, "form.pdf"), await pdoc.save({ useObjectStreams: false }));
const pf = await off.pdfForm("form.pdf");
ok("pdfForm 列出字段", pf.ok && pf.data.fields.some((f) => f.name === "Name"));
const ff = await off.fillPdfForm("form.pdf", { Name: "OpenMizar" });
ok("fillPdfForm 填写", ff.ok && ff.data.filled === 1);

console.log(`\n==== 单测结果：${pass} 通过 / ${fail} 失败 ====`);
if (fail) process.exit(1);
