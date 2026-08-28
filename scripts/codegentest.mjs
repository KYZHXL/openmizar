import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
mkdirSync("shots", { recursive: true });
const ud = mkdtempSync(join(tmpdir(), "mz-cg-"));
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let app, win, errs = [];
try {
  app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, OPENMIZAR_SKIP_ONBOARD: "1", OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
  win = await app.firstWindow();
  win.on("pageerror", (e) => errs.push(String(e.message).slice(0, 120)));
  await win.waitForLoadState("domcontentloaded");
  await win.waitForSelector(".wb2", { timeout: 15000 });
} catch (e) { console.log("  ✗ 启动失败", e.message); console.log(`\n==== 代码生成：${pass}/${fail} ====`); process.exit(1); }

const navDrawer = async (label) => {
  if (!(await win.evaluate(() => !!document.querySelector(".drawer")))) { await win.locator(".sidebar-item", { hasText: "更多" }).click(); await win.waitForTimeout(300); }
  await win.locator(".drawer-item", { hasText: label }).first().click(); await win.waitForTimeout(500);
};
const closeDrawer = async () => { if (await win.evaluate(() => !!document.querySelector(".drawer"))) { await win.locator(".drawer-item", { hasText: "收起" }).click().catch(() => {}); await win.waitForTimeout(300); } };

console.log("[1] 代码生成 · 专属大功能");
await navDrawer("代码生成");
await win.waitForSelector(".codegen", { timeout: 6000 });
await win.waitForTimeout(500);
await win.locator(".cg-input").fill("写一个读取 CSV 并打印每列平均值的函数");
await win.locator(".cg-lang .pw-cat", { hasText: "Python" }).click();
await win.locator(".cg-actions .send-btn").click();
await win.waitForTimeout(1600);
const codeVisible = await win.evaluate(() => (document.querySelector(".cg-code")?.textContent || "").length > 20);
ok("代码生成 → 展示代码", codeVisible);
const hasToast = await win.evaluate(() => !!document.querySelector(".toast"));
ok("生成后有 Toast", hasToast);
// 文件落到工作区
await win.evaluate(() => window.openmizar.invoke({ type: "listFiles" })).then((files) => {
  ok("代码落地工作区 codegen/", (files || []).some((f) => f.name.includes("codegen") || f.name.endsWith(".py")));
});
await win.screenshot({ path: "shots/codegen.png" });

console.log("[2] 运行 · 复制 按钮可用");
ok("有运行按钮", await win.evaluate(() => !!document.querySelector(".cg-actions .tb:nth-child(3)")));

console.log("[3] 之前的外观入口 → 现在真实可用");
await closeDrawer();
// agent-status-pill → Manage
await win.locator("button.agent-status-pill").click();
await win.waitForTimeout(700);
ok("Agent·工作中 pill → 打开 Manage", await win.evaluate(() => !!document.querySelector(".manage") || [...document.querySelectorAll(".mode-toggle button")].some(b => b.textContent.includes("Manage") && b.className.includes("active"))));
// 用户 menu → 设置
await win.locator("button.user-menu").click();
await win.waitForTimeout(600);
ok("用户 menu → 打开设置", await win.evaluate(() => !!document.querySelector(".settings")));
await win.locator(".settings .icon-btn[title='关闭']").click().catch(() => {});
await win.waitForTimeout(400);
// 回到工作台
await win.locator(".mode-toggle button", { hasText: "工作台" }).click();
await win.waitForTimeout(600);
// 折叠右对话条 → 大展示台
await win.locator('button.fold-btn[aria-label="收起对话"]').click();
await win.waitForTimeout(600);
ok("折叠右栏 → 大展示台", await win.evaluate(() => !!document.querySelector(".wb2.chat-folded")));
await win.locator('button.fold-btn[aria-label="展开对话"]').click();
await win.waitForTimeout(400);

console.log("[4] 运行期间无未捕获错误");
ok("无 pageerror", errs.length === 0);

try { await app.close(); } catch {}
try { rmSync(ud, { recursive: true, force: true }); } catch {}
console.log(`\n==== 代码生成 + 入口接线：${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
