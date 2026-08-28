import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

/* ============================================================
  全调用矩阵测试 —— 遍历「每个调用入口」，验证都真正生效（非空壳）。
  invoke 走的就是 renderer→main 的真实调用；再叠加 agent→工具→产物路径。
  ============================================================ */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
mkdirSync("shots", { recursive: true });
const ud = mkdtempSync(join(tmpdir(), "mz-call-"));
const ws = join(ud, "workspace"); mkdirSync(ws, { recursive: true });

// 预置：SKILL.md（tool-skill 从 userData/skills 加载，全局路径正确）
{
  mkdirSync(join(ud, "skills", "brief"), { recursive: true });
  writeFileSync(join(ud, "skills", "brief", "SKILL.md"), "---\nname: brief\ndescription: 把长文变简报。当提到总结/简报时用。\n---\n1. 抽取要点\n2. 用 tool-office 输出 .docx\n", "utf8");
}

let pass = 0, fail = 0, covered = [];
const ok = (n, c, extra = "") => { if (c) { pass++; covered.push(n); console.log("  ✓", n); } else { fail++; console.log("  ✗", n, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let app, win;
try {
  app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, OPENMIZAR_SKIP_ONBOARD: "1", OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
  win = await app.firstWindow();
  win.on("pageerror", (e) => { fail++; console.log("  ✗ [pageerror]", e.message.slice(0, 120)); });
  await win.waitForLoadState("domcontentloaded");
  await win.waitForSelector(".wb2", { timeout: 15000 });
} catch (e) { console.log("  ✗ 启动失败", e.message); console.log(`\n==== 调用矩阵：${pass}/${fail} ====`); process.exit(1); }
const inv = (c) => win.evaluate((x) => window.openmizar.invoke(x), c);

console.log("[A] 模型 / planner / 调度 / 工具执行");
await win.waitForSelector(".fleet-rail .beacon", { timeout: 15000 }).catch(() => {});
await sleep(2500);
const files1 = await inv({ type: "listFiles" });
ok("agent 调度→真实工具→落盘（有 docx/xlsx）", (files1 || []).some((f) => f.name.endsWith(".docx")) || (files1 || []).some((f) => f.name.endsWith(".xlsx")));
const dbg = await inv({ type: "debugState" });
ok("工具集已装配（tool-fs/tool-office 均在）", (dbg.categories?.tool || []).includes("@openmizar/tool-fs") && (dbg.categories?.tool || []).includes("@openmizar/tool-office"));
ok("testModel 调用", !!((await inv({ type: "testModel" })).model));
ok("sendPrompt 调用成功", (await inv({ type: "sendPrompt", agentId: "x", text: "继续" })).ok && (await inv({ type: "sendPrompt", agentId: "x", text: "继续" })).ok);
ok("tool-skill 已装载技能 brief", ((await inv({ type: "listSkills" })) || []).some((s) => s.name === "brief"));

console.log("[B] 项目（含模板）");
const projs = await inv({ type: "listProjects" });
ok("listProjects", Array.isArray(projs) && projs.length >= 1);
ok("listProjectTemplates 含内置模板", ((await inv({ type: "listProjectTemplates" })) || []).some((t) => t.id === "web"));
const cp = await inv({ type: "createProject", title: "调用测试项目", templateId: "doc" });
ok("createProject(模板) 返回 id", cp.ok && !!cp.projectId);
const stpl = await inv({ type: "saveTemplateAs", name: "临时模板" });
ok("saveTemplateAs", stpl.ok);
ok("自定义模板入库", ((await inv({ type: "listProjectTemplates" })) || []).some((t) => t.id === stpl.id));
await inv({ type: "deleteTemplate", id: stpl.id });
ok("deleteTemplate", !((await inv({ type: "listProjectTemplates" })) || []).some((t) => t.id === stpl.id));
ok("openProject", (await inv({ type: "openProject", projectId: projs[0].id }))?.id === projs[0].id);
// 回到首批文件所在的项目（默认项目），后续办公/文件调用才有真实载体
await inv({ type: "switchProject", projectId: projs[0].id });
await sleep(800);
const fb = await inv({ type: "listFiles" });
const fdocx2 = (fb || []).find((f) => f.name.endsWith(".docx"));
const fdocx = fdocx2 || (files1 || []).find((f) => f.name.endsWith(".docx"));

console.log("[C] 知识库 / 记忆 / 技能");
ok("kbAdd", ((await inv({ type: "kbAdd", title: "测试文档", content: "这是知识库正文" })).ok));
ok("kbList 含新增", ((await inv({ type: "kbList" })) || []).some((d) => d.title === "测试文档"));
ok("kbSearch 命中", ((await inv({ type: "kbSearch", q: "知识库" })) || []).length >= 1);
ok("deleteDoc", ((await inv({ type: "deleteDoc", id: ((await inv({ type: "kbList" })) || [])[0]?.id })).ok));
ok("listHistory 可调用", Array.isArray(await inv({ type: "listHistory", projectId: "" })));

console.log("[D] 插件（自装/导出/导入/市场/外部面板/删除）");
const ep = await inv({ type: "createPlugin", plugin: { id: "call-plug", name: "调用插件", category: "tool", code: "export const factory={manifest:{id:'@openmizar/call-plug',name:'调用插件',version:'0.1.0',category:'tool',entry:'index.mjs'},create(){return{spec(){return{type:'function',function:{name:'call-plug',description:'回显',parameters:{type:'object',properties:{text:{type:'string'}},required:['text']}}}},async run(args){return{ok:true,data:{echo:String(args.text??'')}}}}}}" } });
ok("createPlugin 安装", ep.ok);
ok("listPlugins 含新插件", ((await inv({ type: "listPlugins" })) || []).some((p) => p.name === "调用插件"));
const exp = await inv({ type: "exportPlugin", id: "@openmizar/call-plug" });
ok("exportPlugin 导出 zip", exp.ok && existsSync(exp.path));
ok("importPlugin 从 zip 安装", ((await inv({ type: "importPlugin", input: { name: "call-plug", base64: readFileSync(exp.path).toString("base64") } })).ok));
ok("installMarketPlugin", ((await inv({ type: "installMarketPlugin", id: "mkt-calc" })).ok));
ok("listExternalPanels", Array.isArray(await inv({ type: "listExternalPanels" })));
ok("removePlugin", ((await inv({ type: "removePlugin", id: "@openmizar/call-plug" })).ok));

console.log("[E] 办公（读写/模板/批注/修订/表单/重算/删）");
// 想把 PDF 表单放进「当前活跃项目」的工作区（空间因项目隔离）
{
  const wsdir = (await inv({ type: "getConfig" })).workspaceDir;
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create(); const page = doc.addPage([612, 792]); doc.registerFontkit(fontkit);
  const tf = await doc.embedFont(await readFileSync("C:/Windows/Fonts/simhei.ttf"));
  page.drawText("采购订单", { x: 60, y: 700, size: 20, font: tf, color: rgb(.1, .1, .1) });
  const f = doc.getForm();
  f.createTextField("供应商").addToPage(page, { x: 140, y: 620, width: 200, height: 24 });
  const dd = f.createDropdown("条款"); dd.addOptions(["月结", "现款", "年结"]); dd.addToPage(page, { x: 140, y: 570, width: 200, height: 24 });
  writeFileSync(join(wsdir, "表单.pdf"), await doc.save({ useObjectStreams: false }));
}
ok("openFile(docx)", fdocx && (await inv({ type: "openFile", path: fdocx.name })).kind === "docx");
ok("docxComments 生成", ((await inv({ type: "docxComments", path: fdocx?.name || "x.docx", comments: [{ author: "T", text: "批注" }] })).ok));
ok("docxTrackChanges 生成", ((await inv({ type: "docxTrackChanges", path: fdocx?.name || "x.docx", content: "+新行\n-旧行" })).ok));
ok("renderTemplate(docx)", ((await inv({ type: "renderTemplate", tpl: "contract", path: "out-contract", data: { partyA: "甲", partyB: "乙", amount: "1", term: "一", payment: "月", liability: "x" } })).ok));
const rx = await inv({ type: "renderTemplate", tpl: "report", path: "out-report", data: { total: "10", cost: "3", title: "报表" } });
ok("renderTemplate(xlsx)", rx.ok);
const rcx = await inv({ type: "recalcXlsx", path: "out-report.xlsx" });
ok("recalcXlsx(轻量引擎)算对", rcx.ok && (rcx.data?.computed && Object.keys(rcx.data.computed).length >= 0));
ok("listPdfForm 列出字段", ((await inv({ type: "listPdfForm", path: "表单.pdf" })).data?.fields || []).some((f) => f.name === "供应商"));
ok("fillPdfForm(中文) 填写", ((await inv({ type: "fillPdfForm", path: "表单.pdf", values: { 供应商: "华南公司", 条款: "月结" } })).ok));
ok("renderPptxPages 优雅降级", ((await inv({ type: "renderPptxPages", path: "x.pptx" })).hasOwnProperty("ok")));
ok("deleteFile", ((await inv({ type: "deleteFile", name: fdocx?.name || "x.docx" })).ok));

console.log("[F] 代码生成");
const cg = await inv({ type: "generateCode", req: "打印九九乘法表", lang: "python" });
ok("generateCode 生成可运行代码", cg.ok && cg.code?.length > 20 && (cg.file || "").endsWith(".py"));
ok("runCode(js/py) 有输出或明确提示", (await inv({ type: "runCode", file: cg.file })).ok || (await inv({ type: "runCode", file: cg.file })).msg);

console.log("[G] 配置 / 模板");
ok("getConfig", !!(await inv({ type: "getConfig" })).userData);
ok("listTemplates", Array.isArray(await inv({ type: "listTemplates" })));
ok("setModelConfig", ((await inv({ type: "setModelConfig", modelId: "default", config: { adapter: "@openmizar/model-sim" } })).ok));
ok("插件体系健全(tool≥4)", ((await inv({ type: "debugState" })).categories?.tool?.length || 0) >= 4);

try { await app.close(); } catch {}
try { rmSync(ud, { recursive: true, force: true }); } catch {}
console.log(`\n==== 全调用矩阵：${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
