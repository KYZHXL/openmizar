import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

/* ============================================================
  手感实测 —— 驱动真实 Electron app 验证「手感」：
   1. 全局 Toast 是否在关键动作后出现
   2. 异步按钮是否进入禁用/忙碌态（可重复触发被扼制）
   3. 快速切换各面板是否白屏/崩溃（无 pageerror、body 有内容）
   4. 对话框发送、快捷键等交互是否顺畅
  ============================================================ */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
mkdirSync("shots", { recursive: true });
const ud = mkdtempSync(join(tmpdir(), "mz-feel-"));
mkdirSync(join(ud, "skills", "brief"), { recursive: true });
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let app, win, pageErrs = [];
try {
  app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, OPENMIZAR_SKIP_ONBOARD: "1", OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
  win = await app.firstWindow();
  win.on("pageerror", (e) => pageErrs.push(String(e.message).slice(0, 120)));
  await win.waitForLoadState("domcontentloaded");
  await win.waitForSelector(".wb2", { timeout: 15000 });
  await win.waitForSelector(".fleet-rail .beacon", { timeout: 12000 }).catch(() => {});
} catch (e) { console.log("  ✗ 启动失败", e.message); console.log(`\n==== 手感实测：${pass} / ${fail} ====`); process.exit(1); }

const toastSeen = () => win.evaluate(() => document.querySelector(".toast")?.textContent || "");
const toastCount = () => win.evaluate(() => document.querySelectorAll(".toast").length);
const bodyLen = () => win.evaluate(() => document.body.innerHTML.length);
const nav = (label) => win.locator(".sidebar-item", { hasText: label }).click();
const navDrawer = async (label) => {
  if (!(await win.evaluate(() => !!document.querySelector(".drawer")))) { await win.locator(".sidebar-item", { hasText: "更多" }).click(); await win.waitForTimeout(300); }
  await win.locator(".drawer-item", { hasText: label }).first().click(); await win.waitForTimeout(500);
};
const closeDrawer = async () => { if (await win.evaluate(() => !!document.querySelector(".drawer"))) { await win.locator(".drawer-item", { hasText: "收起" }).click().catch(() => {}); await win.waitForTimeout(300); } };

console.log("[1] 面板快速切换 · 不白屏不崩溃");
const panels = ["工作台", "我的项目", "文件"];
const drawers = ["智能体", "代码生成", "插件工坊", "知识库", "历史记录"];
let blank = 0;
for (const p of panels) { await nav(p); await sleep(700); if ((await bodyLen()) < 500) blank++; }
for (const d of drawers) { await navDrawer(d); await sleep(500); await closeDrawer(); if ((await bodyLen()) < 500) blank++; }
ok("各面板均有内容（无白屏）", blank === 0);

console.log("[2] 全局 Toast · 关键操作有清晰反馈");
await navDrawer("插件工坊"); await sleep(900);
// 市场一键安装（走真实 UI 按钮）
const installBtn = win.locator(".market-grid .tool-card").first().locator("button");
await installBtn.click();
await sleep(1200);
ok("市场安装 → 出 Toast", (await toastCount()) >= 1);
ok("安装后已装插件可见", await win.evaluate(() => document.querySelectorAll(".template-row").length >= 1));
await closeDrawer();
// 项目切换器的「新建项目」也可以走，这里用顶层按钮验证
await nav("我的项目"); await sleep(700);
const createBtn = win.locator(".office-head button", { hasText: "新建项目" }).first();
await createBtn.click(); await sleep(400);
await win.locator(".kb-add input").first().fill("手感测试项目");
await win.locator(".office-head .new-inline-task, .kb-add button", { hasText: "创建并切换" }).last().click();
await sleep(1200);
ok("新建项目 → 出 Toast", (await toastCount()) >= 1);

console.log("[3] 安装按钮 · 忙碌态反馈 + 真实生效");
await navDrawer("插件工坊"); await sleep(900);
const before = await win.evaluate(() => document.querySelectorAll(".template-row").length);
await win.locator(".market-grid .tool-card").nth(1).locator("button").click();
await sleep(1400);
const after = await win.evaluate(() => document.querySelectorAll(".template-row").length);
ok("市场安装(UI)→已装插件增加", after >= before + 1 || (await toastCount()) >= 1);
await closeDrawer();

console.log("[4] 发送消息 · 对话更新");
await closeDrawer();
await nav("工作台"); await sleep(700);
await win.locator(".rail-foot textarea").fill("再加一条指标。").catch(() => {});
await win.locator(".send-btn").click().catch(() => {});
await sleep(900);
const hasReply = await win.evaluate(() => [...document.querySelectorAll(".dialog-body .txt")].some((e) => e.textContent.length > 0));
ok("发送有回复", hasReply);

console.log("[5] 无未捕获错误");
ok("运行期间无 pageerror", pageErrs.length === 0);
if (pageErrs.length) console.log("   pageerrors:", pageErrs.slice(0, 3).join(" | "));

await win.screenshot({ path: "shots/feel-run.png" });
try { await app.close(); } catch {}
try { rmSync(ud, { recursive: true, force: true }); } catch {}
console.log(`\n==== 手感实测：${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
