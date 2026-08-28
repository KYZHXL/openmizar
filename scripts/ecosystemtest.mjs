import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const ud = mkdtempSync(join(tmpdir(), "mz-eco-"));
mkdirSync(ud, { recursive: true });

// dsh 插件：同时注册 tool/memory/agent/panel 接缝
mkdirSync(join(ud, "dsh", "multi-dsh"), { recursive: true });
writeFileSync(join(ud, "dsh", "multi-dsh", "package.json"), JSON.stringify({ name: "multi-dsh", version: "0.1.0", main: "index.mjs", type: "module" }, null, 2));
writeFileSync(join(ud, "dsh", "multi-dsh", "index.mjs"), [
  "export function apply(ctx) {",
  "  ctx.tool('greet', { description: '问好', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }, run: async ({ name }) => ({ output: '你好 ' + name }) });",
  "  ctx.memory('vault', { write: async (e) => {}, read: async (k) => ({ key: k, value: 'x', ts: 0 }), search: async () => [], list: async () => [] });",
  "  ctx.agent('worker', { run: async (mission, c) => {} });",
  "  ctx.panel('ext', { title: '外部面板', mount: 'dock', remote: 'https://example.com' });",
  "}",
].join("\n"), "utf8");

let pass = 0, fail = 0; const ok = (n, c, e = "") => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n, e); } };
let app, win;
try {
  app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, OPENMIZAR_SKIP_ONBOARD: "1", OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
  win = await app.firstWindow();
  win.on("pageerror", (e) => { fail++; console.log("  ✗ [pageerror]", e.message.slice(0, 120)); });
  await win.waitForLoadState("domcontentloaded");
  await win.waitForSelector(".wb2", { timeout: 15000 });
} catch (e) { console.log("  ✗ 启动失败", e.message); console.log(`\n==== 生态测试：${pass} / ${fail} ====`); process.exit(1); }
const invoke = (c) => win.evaluate((cmd) => window.openmizar.invoke(cmd), c);

console.log("[1] 项目模板：一键套用 agent 阵容 + 技能 + 插件");
{
  const r = await invoke({ type: "createProject", title: "官网模板项目", templateId: "web" });
  ok("返回预置 agent 阵容", r.ok && (r.roster || []).includes("Aria"));
  const skills = await invoke({ type: "listSkills" });
  ok("模板预置技能生效", (skills || []).some((s) => s.name === "web-copy"));
  const plugins = await invoke({ type: "listPlugins" });
  ok("模板预置插件安装", (plugins || []).some((p) => p.name === "官网助手"));
  const st = await invoke({ type: "debugState" });
  ok("模板插件已接入工具集", (st.dynamicToolIds || []).includes("@openmizar/plug-hero"));
}

console.log("[2] dsh 兼容扩展到 memory / agent / panel 接缝");
{
  const st = await invoke({ type: "debugState" });
  const cat = st.categories || {};
  ok("dsh tool 已注册", (st.dynamicToolIds || []).includes("@openmizar/mcp-dsh-greet"));
  ok("dsh memory 已注册", (cat.memory || []).includes("@openmizar/mcp-dsh-mem-vault"));
  ok("dsh agent 已注册", (cat.agent || []).includes("@openmizar/mcp-dsh-agent-worker"));
  ok("dsh panel 已注册", (cat["ui-panel"] || []).includes("@openmizar/mcp-dsh-panel-ext"));
}

console.log("[3] 插件生态：导出 zip / 从 zip 安装");
{
  const code = "export const factory={manifest:{id:'@openmizar/plug-share',name:'分享工具',version:'0.1.0',category:'tool',entry:'index.mjs'},create(){return{spec(){return{type:'function',function:{name:'plug-share',description:'x',parameters:{type:'object',properties:{},required:[]}}}},async run(){return{ok:true,data:{}}}}}}";
  await invoke({ type: "createPlugin", plugin: { id: "plug-share", name: "分享工具", category: "tool", code } });
  const ex = await invoke({ type: "exportPlugin", id: "@openmizar/plug-share" });
  ok("导出 zip", ex.ok && existsSync(ex.path));
  const base64 = readFileSync(ex.path).toString("base64");
  const im = await invoke({ type: "importPlugin", input: { name: "plug-share", base64 } });
  ok("从 zip 安装", im.ok && im.id === "@openmizar/plug-share");
  const plugins = await invoke({ type: "listPlugins" });
  ok("导入后可见", (plugins || []).some((p) => p.name === "分享工具"));
}

console.log("[4] 模板编辑器：把当前项目存为模板");
{
  const st = await invoke({ type: "debugState" });
  // 切回默认项目再录制
  const projs = await invoke({ type: "listProjects" });
  const def = (projs || []).find((p) => p.status === "running") || (projs || [])[0];
  await invoke({ type: "switchProject", projectId: def?.id });
  const sv = await invoke({ type: "saveTemplateAs", name: "我的官网模板" });
  ok("另存为模板返回 id", sv.ok && !!sv.id);
  const tpls = await invoke({ type: "listProjectTemplates" });
  ok("自定义模板出现在模板库", (tpls || []).some((t) => t.id === sv.id && t.custom === true));
  // 用自定义模板新建项目
  const r2 = await invoke({ type: "createProject", title: "用我的模板", templateId: sv.id });
  ok("用自定义模板新建项目", r2.ok);
}

console.log("[5] 插件市场：浏览 + 一键安装");
{
  const mkt = await invoke({ type: "listMarketPlugins" });
  ok("市场有插件", (mkt || []).length >= 3);
  const mi = await invoke({ type: "installMarketPlugin", id: "mkt-calc" });
  ok("市场一键安装", mi.ok);
  const st = await invoke({ type: "debugState" });
  ok("市场插件接入工具集", (st.dynamicToolIds || []).includes("@openmizar/mkt-calc"));
}

console.log("[6] 外部面板（dsh remote 桥）");
{
  const ext = await invoke({ type: "listExternalPanels" });
  ok("外部面板注册并可渲染", (ext || []).some((p) => p.id === "@openmizar/mcp-dsh-panel-ext" && p.remote === "https://example.com"));
}

try { rmSync(ud, { recursive: true, force: true }); } catch {}
try { await app.close(); } catch {}
console.log(`\n==== 生态扩展测试：${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
