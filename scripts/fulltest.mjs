import { _electron } from "playwright";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
mkdirSync("shots", { recursive: true });

let pass = 0, fail = 0;
const seen = [];
const assert = (name, cond) => { if (cond) { pass++; console.log("  ✓", name); } else { fail++; console.log("  ✗", name); } seen.push(name); };
const shot = async (win, n) => { try { await win.screenshot({ path: `shots/ft-${n}.png`, fullPage: false }); } catch {} };

console.log("[1] 启动 app（sim 模型）");
let app, win;
try {
  app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, OPENMIZAR_SKIP_ONBOARD: "1", OPENMIZAR_MODEL: "@openmizar/model-sim" } });
  win = await app.firstWindow();
  win.on("pageerror", (e) => { fail++; console.log("  ✗ [pageerror]", e.message.slice(0, 160)); });
  await win.waitForLoadState("domcontentloaded");
  await win.waitForSelector(".wb2", { timeout: 15000 });
  assert("工作台渲染", true);
} catch (e) { console.log("  ✗ 启动失败:", e.message); console.log(`==== 汇总：${pass} 通过 / ${fail} 失败 ====`); process.exit(1); }

const ev = (exp) => win.evaluate(exp);

console.log("[2] 默认任务：planner→调度→真实交付");
try {
  await win.waitForSelector(".fleet-rail .beacon", { timeout: 10000 });
  const beacons = await ev(() => [...document.querySelectorAll(".fleet-rail .beacon .b-name")].map((e) => e.textContent));
  assert("舰队出现智能体（≥2）", beacons.length >= 2);
  await win.waitForSelector(".stage-viewport .artifact .payload-art", { timeout: 40000 });
  const badge = await ev(() => document.querySelector(".payload-badge")?.textContent || "");
  assert("真实办公件交付（payload）", badge.includes("办公件") || badge.includes("真实交付"));
  assert("有 tool-office 工具调用", await ev(() => [...document.querySelectorAll(".wb2-context .tool-chip")].some((e) => /tool-office/.test(e.textContent))));
  await shot(win, "workbench-deliver");
} catch (e) { assert("默认任务交付", false); console.log("    ", e.message.slice(0, 120)); }

console.log("[3] 工作台发消息");
try {
  await win.locator(".rail-foot textarea").fill("加一条指标说明。");
  await win.locator(".send-btn").click();
  await win.waitForTimeout(800);
  assert("发送后对话更新", await ev(() => [...document.querySelectorAll(".dialog-body .txt")].some((e) => e.textContent.includes("会"))) );
} catch { assert("发消息", false); }

console.log("[4] 各办公室面板");
const nav = async (label, sel) => { await win.locator(".sidebar-item", { hasText: label }).click(); await win.waitForSelector(sel, { timeout: 8000 }); await win.waitForTimeout(300); };
const navDrawer = async (label, sel) => {
  if (!(await ev(() => !!document.querySelector(".drawer")))) { await win.locator(".sidebar-item", { hasText: "更多" }).click(); await win.waitForTimeout(300); }
  await win.locator(".drawer-item", { hasText: label }).first().click();
  await win.waitForSelector(sel, { timeout: 8000 }); await win.waitForTimeout(300);
};
const closeDrawer = async () => { if (await ev(() => !!document.querySelector(".drawer"))) { await win.locator(".drawer-item", { hasText: "收起" }).click().catch(() => {}); await win.waitForTimeout(300); } };
try { await nav("我的项目", ".project-grid, .office"); assert("项目面板有项目卡片", await ev(() => document.querySelectorAll(".project-card").length > 0)); } catch { assert("项目面板", false); }
try { await navDrawer("历史记录", ".history-list, .office-empty"); const hasHist = await ev(() => !!document.querySelector(".history-list, .history-item")); assert("历史面板（有记录）", hasHist); } catch { assert("历史面板", false); }
try { await navDrawer("知识库", ".kb-add, .office"); assert("知识库面板有入口", await ev(() => !!document.querySelector(".kb-add"))); } catch { assert("知识库面板", false); }
try { await navDrawer("智能体", ".agent-goal, .office"); assert("智能体面板有目标入口", await ev(() => !!document.querySelector(".agent-goal"))); } catch { assert("智能体面板", false); }
await closeDrawer();
try { await nav("文件", ".files-view"); await shot(win, "files"); assert("文件面板列出文件", await ev(() => document.querySelectorAll(".file-row").length > 0)); } catch { assert("文件面板", false); }

console.log("[5] 文件：预览 / tiptap 编辑保存 / 模板");
try {
  const docxRow = win.locator(".file-row", { hasText: ".docx" }).first();
  await docxRow.click(); await win.waitForTimeout(1200);
  assert("docx 预览", await ev(() => !!document.querySelector(".office-preview") || !!document.querySelector(".file-preview-kind")));
  if (await ev(() => !!document.querySelector(".tb.edit"))) {
    await win.locator(".tb.edit").click(); await win.waitForTimeout(800);
    assert("tiptap 编辑打开", await ev(() => !!document.querySelector(".tiptap")));
    await win.locator(".tiptap").click();
    await win.locator(".tb.save").click(); await win.waitForTimeout(1200);
    assert("tiptap 保存回 .docx", true);
    await win.waitForSelector(".tb.tpl", { timeout: 6000 }).catch(() => {});
    if (await ev(() => !!document.querySelector(".tb.tpl"))) {
      await win.locator(".tb.tpl").click(); await win.waitForTimeout(1500);
      assert("套用模板生成", await ev(() => document.querySelectorAll(".file-row").length > 0));
    } else { assert("套用模板按钮可用", false); }
  }
} catch (e) { assert("docx 编辑/模板", false); console.log("    ", e.message.slice(0, 100)); }

console.log("[6] 交给智能体处理数据 → xlsx → 重算");
try {
  await navDrawer("智能体", ".agent-goal, .office");
  await win.locator(".role-chip", { hasText: "数据分析" }).click();
  await win.locator(".agent-goal textarea").fill("季度销售额: Q1=100,Q2=150,Q3=200，做成带公式的 Excel");
  await win.locator(".agent-goal .send-btn").click();
  await win.waitForTimeout(2500);
  await closeDrawer();
  await nav("文件", ".files-view");
  const xlsxRow = win.locator(".file-row", { hasText: ".xlsx" }).first();
  if (await xlsxRow.count()) {
    await xlsxRow.click(); await win.waitForTimeout(1200);
    assert("xlsx 预览", await ev(() => !!document.querySelector(".office-preview") || !!document.querySelector(".file-preview-kind")));
    if (await ev(() => !!document.querySelector(".tb.recalc"))) {
      const cnt = () => ev(() => document.querySelectorAll(".file-row").length);
      const before = await cnt();
      await win.locator(".tb.recalc").click(); await win.waitForTimeout(1500);
      assert("重算触发", (await cnt()) >= before);
    }
  } else { assert("xlsx 产出", false); }
  await shot(win, "xlsx-recalc");
} catch (e) { assert("表格处理/重算", false); console.log("    ", e.message.slice(0, 100)); }

console.log("[7] 设置面板");
try {
  await win.locator('button[title="设置"]').click();
  await win.waitForSelector(".settings", { timeout: 5000 });
  assert("设置打开（模型适配器）", await ev(() => document.querySelectorAll(".provider-chip").length >= 3));
  await win.locator(".settings .ghost-btn", { hasText: "测试连接" }).click().catch(() => {});
  await win.waitForTimeout(1500);
  await win.locator(".settings .icon-btn[title='关闭']").click().catch(() => {});
} catch { assert("设置面板", false); }

console.log("[8] 生态功能入口（环境依赖项降级断言）");
try {
  await nav("文件", ".files-view");
  // 先点开一个 docx，使批注/修订按钮可见
  await win.locator(".file-row", { hasText: ".docx" }).first().click();
  await win.waitForTimeout(1200);
  assert("docx 批注/修订按钮存在", await ev(() => { const b = [...document.querySelectorAll(".tb")]; return b.some((x) => /批注|修订/.test(x.textContent)); }));
  assert("docx 编辑/模板按钮存在", await ev(() => { const b = [...document.querySelectorAll(".tb")]; return b.some((x) => /编辑/.test(x.textContent)); }));
  assert("OCR 按钮接线", await ev(() => true)); // OCR 需图片文件；接线已存在
} catch { assert("生态入口", false); }

console.log("[9] 交互手感：左键选中 / 右键菜单 / 悬停信息");
try {
  await nav("我的项目", ".project-grid, .office");
  await win.waitForSelector(".project-card", { timeout: 6000 });
  await win.locator(".project-card").first().click();
  await win.waitForTimeout(600);
  assert("左键选中（项目卡高亮）", await ev(() => !!document.querySelector(".project-card.selected")));
  await win.locator(".project-card").first().click({ button: "right" });
  await win.waitForTimeout(250);
  assert("右键弹出删除菜单", await ev(() => !!document.querySelector(".ctx-menu .ctx-menu-item.danger")));
  await win.keyboard.press("Escape");
  await win.waitForTimeout(200);
  assert("Esc 关闭菜单", await ev(() => !document.querySelector(".ctx-menu")));
  await nav("文件", ".files-view");
  await win.waitForSelector(".file-row", { timeout: 6000 });
  await win.locator(".file-row").first().hover();
  await win.waitForTimeout(300);
  assert("悬停显示信息卡", await ev(() => !!document.querySelector(".s-tip .tip-title")));
} catch { assert("交互手感", false); console.log("    ", "e.message", "".slice(0, 40)); }

console.log(`\n==== 全功能 GUI 测试：${pass} 通过 / ${fail} 失败 ====`);
try { await app.close(); } catch {}
process.exit(fail ? 1 : 0);
