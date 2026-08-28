import { _electron } from "playwright";
import { build } from "esbuild";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFile, writeFile } from "node:fs/promises";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
mkdirSync("shots", { recursive: true });
const ud = mkdtempSync(join(tmpdir(), "mz-office-tour-"));
const ws = join(ud, "workspace"); const tpl = join(ud, "templates"); mkdirSync(ws, { recursive: true });

// 用 office 工具生成真实交付物：季度报表 xlsx（含公式） + 采购订单表单 pdf（已填）
await build({ entryPoints: ["src/main/plugins/tool-office/index.ts"], bundle: true, format: "cjs", platform: "node", target: "node18", outfile: "out/tour.cjs", external: ["html-docx-js", "tesseract.js", "pdfjs-dist"], logLevel: "silent" });
const { OfficeTool } = createRequire(import.meta.url)(join(root, "out/tour.cjs"));
const off = new OfficeTool(ws, tpl); const ctx = { agentId: "x", emit: () => {} };
await off.run({ op: "renderTemplate", tpl: "report", path: "季度报表", data: { total: "496000", cost: "288000", title: "季度报表" } }, ctx);
// 造表单并填写
const doc = await PDFDocument.create(); const page = doc.addPage([612, 792]); doc.registerFontkit(fontkit);
const tf = await doc.embedFont(await readFile("C:/Windows/Fonts/simhei.ttf"));
page.drawText("采购订单", { x: 60, y: 700, size: 20, font: tf, color: rgb(.1, .1, .1) });
const f = doc.getForm();
f.createTextField("供应商").addToPage(page, { x: 140, y: 620, width: 200, height: 24 });
f.createTextField("金额").addToPage(page, { x: 140, y: 570, width: 140, height: 24 });
const dd = f.createDropdown("条款"); dd.addOptions(["月结", "现款", "年结"]); dd.addToPage(page, { x: 140, y: 520, width: 200, height: 24 });
await writeFile(join(ws, "采购订单表单.pdf"), await doc.save({ useObjectStreams: false }));
await off.run({ op: "fillForm", path: "采购订单表单.pdf", values: { 供应商: "华南科技有限公司", 金额: "486000", 条款: "月结" } }, ctx);

// 启动 app 演示
const app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
const win = await app.firstWindow();
await win.waitForLoadState("domcontentloaded");
await win.waitForSelector(".wb2", { timeout: 15000 });
await win.locator(".sidebar-item", { hasText: "文件" }).click();
await win.waitForSelector(".file-row", { timeout: 8000 });
// xlsx 重算
await win.locator(".file-row", { hasText: ".xlsx" }).first().click();
await win.waitForTimeout(800);
await win.locator(".tb.recalc").click(); await win.waitForTimeout(1200);
await win.screenshot({ path: "shots/office-xlsx-recalc.png" });
// pdf 表单（已填）
await win.locator(".file-row", { hasText: ".pdf" }).first().click();
await win.waitForTimeout(1000);
await win.screenshot({ path: "shots/office-pdf-form.png" });
await app.close();
rmSync(ud, { recursive: true, force: true });
rmSync(join(root, "out/tour.cjs"), { force: true });
console.log("OFFICE TOUR DONE");
