import { _electron } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
mkdirSync("shots", { recursive: true });
const ud = mkdtempSync(join(tmpdir(), "mz-tour-"));
mkdirSync(join(ud, "workspace"), { recursive: true });
const app = await _electron.launch({ args: [".", "--userDataDir=" + ud], cwd: root, env: { ...process.env, OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
const win = await app.firstWindow();
await win.waitForLoadState("domcontentloaded");
await win.waitForSelector(".wb2", { timeout: 15000 });
await win.waitForSelector(".fleet-rail .beacon", { timeout: 12000 });
// Manage 舰队 + 悬停智能体卡
await win.locator(".mode-toggle button", { hasText: "Manage" }).click();
await win.waitForTimeout(600);
await win.locator(".agent-card").first().hover();
await win.waitForTimeout(400);
await win.screenshot({ path: "shots/tour-manage-hover.png" });
// 右键智能体卡 → 菜单
await win.locator(".agent-card").first().click({ button: "right" });
await win.waitForTimeout(300);
await win.screenshot({ path: "shots/tour-manage-menu.png" });
await win.keyboard.press("Escape");
// 我的项目 → 右键菜单
await win.locator(".sidebar-item", { hasText: "我的项目" }).click();
await win.waitForSelector(".project-grid, .office", { timeout: 8000 });
await win.waitForTimeout(400);
await win.locator(".project-card").first().click({ button: "right" });
await win.waitForTimeout(300);
await win.screenshot({ path: "shots/tour-projects-menu.png" });
await app.close();
console.log("TOUR DONE");
