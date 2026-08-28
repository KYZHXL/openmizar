import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/* ============================================================
  三大新能力验证：多项目工作区 / Skills 兼容 / 自改装插件 + dsh 兼容。
  通过 window.openmizar.invoke 驱动真实 harness，断言真实状态。
  ============================================================ */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const ud = mkdtempSync(join(tmpdir(), "mz-feat-"));
mkdirSync(ud, { recursive: true });

// 预置：一个 SKILL.md 技能 + 一个 dsh 风格插件
mkdirSync(join(ud, "skills", "pdf-tool"), { recursive: true });
writeFileSync(join(ud, "skills", "pdf-tool", "SKILL.md"), [
  "---", "name: pdf-tool", "description: 总结 PDF 为要点。当用户提到 PDF 时使用。", "---", "",
  "1. 用 tool-office 打开 PDF 并抽取文本", "2. 归纳为要点", "3. 用 tool-office 输出 .docx",
].join("\n"), "utf8");

mkdirSync(join(ud, "dsh", "greet-dsh"), { recursive: true });
writeFileSync(join(ud, "dsh", "greet-dsh", "package.json"), JSON.stringify({ name: "greet-dsh", version: "0.1.0", main: "index.mjs", type: "module" }, null, 2));
writeFileSync(join(ud, "dsh", "greet-dsh", "index.mjs"), [
  "export function apply(ctx) {",
  "  ctx.tool('greet', { description: '向某人问好', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }, run: async ({ name }) => ({ output: '你好, ' + name }) });",
  "}",
].join("\n"), "utf8");

let pass = 0, fail = 0;
const ok = (n, c, extra = "") => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let app, win;
try {
  app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, OPENMIZAR_SKIP_ONBOARD: "1", OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
  win = await app.firstWindow();
  win.on("pageerror", (e) => { fail++; console.log("  ✗ [pageerror]", e.message.slice(0, 140)); });
  await win.waitForLoadState("domcontentloaded");
  await win.waitForSelector(".wb2", { timeout: 15000 });
} catch (e) { console.log("  ✗ 启动失败", e.message); console.log(`\n==== 功能测试：${pass} / ${fail} ====`); process.exit(1); }
const invoke = (cmd) => win.evaluate((c) => window.openmizar.invoke(c), cmd);

console.log("[1] 技能兼容（SKILL.md → tool-skill）");
{
  const skills = await invoke({ type: "listSkills" });
  ok("加载 pdf-tool 技能", (skills || []).some((s) => s.name === "pdf-tool") && (skills || []).some((s) => s.preview));
}

console.log("[2] 项目工作区：创建 / 切换 / 隔离");
{
  const projs0 = await invoke({ type: "listProjects" });
  ok("启动即有默认项目", (projs0 || []).length >= 1);
  const A = await invoke({ type: "createProject", title: "项目A-官网改版", goal: "官网改版" });
  const aId = A.projectId;
  ok("创建项目并返回 id", A.ok && !!aId);
  // 在 A 的工作区放一个文件
  mkdirSync(join(ud, "projects", aId, "workspace"), { recursive: true });
  writeFileSync(join(ud, "projects", aId, "workspace", "probe.txt"), "A 的文件", "utf8");
  const fa = await invoke({ type: "listFiles" });
  ok("项目A 能看到自己的文件", (fa || []).some((f) => f.name === "probe.txt"));
  const B = await invoke({ type: "createProject", title: "项目B-数据看板", goal: "数据看板" });
  ok("切换到项目B", B.ok && B.projectId !== aId);
  const fb = await invoke({ type: "listFiles" });
  ok("项目B 看不到 A 的文件（隔离）", !(fb || []).some((f) => f.name === "probe.txt"));
  await invoke({ type: "switchProject", projectId: aId });
  const fa2 = await invoke({ type: "listFiles" });
  ok("切回项目A 文件仍在", (fa2 || []).some((f) => f.name === "probe.txt"));
}

console.log("[3] 自改装：安装一个插件 → 热装载给智能体");
{
  const code = "export const factory = { manifest: { id: '@openmizar/plug-echo', name: '回声工具', version: '0.1.0', category: 'tool', entry: 'index.js' }, create() { return { spec() { return { type: 'function', function: { name: 'plug-echo', description: '回显文本', parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } } }; }, async run(args) { return { ok: true, data: { echo: String(args.text ?? '') } }; } }; } };";
  const r = await invoke({ type: "createPlugin", plugin: { id: "plug-echo", name: "回声工具", category: "tool", code } });
  ok("安装插件返回 ok", r.ok);
  const plugins = await invoke({ type: "listPlugins" });
  ok("listPlugins 可见新插件", (plugins || []).some((p) => p.name === "回声工具"));
  const st = await invoke({ type: "debugState" });
  ok("插件工具已加入智能体动态工具集", (st.dynamicToolIds || []).some((id) => id === "@openmizar/plug-echo"));
  const pdir = join(ud, "projects", st.activeProjectId, "plugins", "plug-echo");
  const gdir = join(ud, "plugins", "plug-echo");
  const dirExists = existsSync(join(pdir, "index.mjs")) || existsSync(join(gdir, "index.mjs"));
  if (!dirExists) console.log("       排查：activeProjectId=", st.activeProjectId, "| 尝试目录", existsSync(pdir) ? "pdir存在" : "pdir不存在", existsSync(gdir) ? "| gdir存在" : "");
  ok("插件落盘到项目 plugins 目录", dirExists);
}

console.log("[4] DeepSeek Harness 兼容（dsh apply 风格）");
{
  const st = await invoke({ type: "debugState" });
  ok("dsh 插件的工具已注册为动态工具", (st.dynamicToolIds || []).some((id) => id === "@openmizar/mcp-dsh-greet"));
}

console.log("\n[5] 项目切换器 UI 存在");
{
  ok("顶栏项目切换器", await win.evaluate(() => !!document.querySelector(".project-switch-btn")));
  ok("侧栏含 更多(二级入口)", await win.evaluate(() => [...document.querySelectorAll(".sidebar-section .sidebar-item")].some((e) => e.textContent.includes("更多"))));
}

try { rmSync(ud, { recursive: true, force: true }); } catch {}
try { await app.close(); } catch {}
console.log(`\n==== 三大能力测试：${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
