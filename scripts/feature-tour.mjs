import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
mkdirSync("shots", { recursive: true });
const ud = mkdtempSync(join(tmpdir(), "mz-feat-tour-"));
mkdirSync(join(ud, "skills", "pdf-sum"), { recursive: true });
writeFileSync(join(ud, "skills", "pdf-sum", "SKILL.md"), "---\nname: pdf-summary\ndescription: 用要点总结 PDF。当用户提到 PDF 时用它。\n---\n1. tool-office 打开 PDF 抽文本\n2. 归纳为要点\n3. 用 tool-office 输出 .docx\n", "utf8");
const app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
const win = await app.firstWindow();
await win.waitForLoadState("domcontentloaded");
await win.waitForSelector(".wb2", { timeout: 15000 });
await win.waitForSelector(".fleet-rail .beacon", { timeout: 12000 });
// 创建几个项目
await win.evaluate(() => window.openmizar.invoke({ type: "createProject", title: "新店开业", goal: "新店数字开户材料" }));
await win.waitForTimeout(600);
await win.evaluate(() => window.openmizar.invoke({ type: "createProject", title: "官网改版", goal: "重构产品官网" }));
await win.waitForTimeout(600);
// 项目切换器
await win.locator(".project-switch-btn").click();
await win.waitForTimeout(400);
await win.screenshot({ path: "shots/feat-project-switcher.png" });
await win.keyboard.press("Escape");
// 我的项目面板
await win.locator(".sidebar-item", { hasText: "我的项目" }).click();
await win.waitForSelector(".project-grid", { timeout: 6000 });
await win.waitForTimeout(400);
await win.screenshot({ path: "shots/feat-projects-list.png" });
// 插件工坊：装一个插件
await win.locator(".sidebar-item", { hasText: "插件工坊" }).click();
await win.waitForSelector(".pw-grid", { timeout: 6000 });
await win.waitForTimeout(300);
const code = "export const factory = { manifest: { id: '@openmizar/plug-echo', name: '回声工具', version: '0.1.0', category: 'tool', entry: 'index.mjs' }, create() { return { spec() { return { type: 'function', function: { name: 'plug-echo', description: '回显输入文本', parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } } }; }, async run(args) { return { ok: true, data: { echo: String(args.text ?? '') } }; } }; } };";
await win.evaluate((c) => window.openmizar.invoke({ type: "createPlugin", plugin: { name: "回声工具", category: "tool", code: c } }), code);
await win.waitForTimeout(700);
await win.screenshot({ path: "shots/feat-plugin-workshop.png" });
// 工具箱技能
await win.locator(".sidebar-item", { hasText: "工具箱" }).click();
await win.waitForSelector(".tool-grid", { timeout: 6000 });
await win.waitForTimeout(500);
await win.screenshot({ path: "shots/feat-skills.png" });
await app.close();
rmSync(ud, { recursive: true, force: true });
console.log("FEAT TOUR DONE");
