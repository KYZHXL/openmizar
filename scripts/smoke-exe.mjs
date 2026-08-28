import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const ud = mkdtempSync(join(tmpdir(), "mz-smoke-"));
mkdirSync(join(ud, "workspace"), { recursive: true });
const app = await _electron.launch({
  executablePath: "release/win-unpacked/OpenMizar.exe",
  env: { ...process.env, OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud },
});
const win = await app.firstWindow();
await win.waitForLoadState("domcontentloaded");
await win.waitForSelector(".wb2", { timeout: 15000 });
await win.waitForSelector(".fleet-rail .beacon", { timeout: 10000 });
await win.locator(".fleet-rail .beacon").first().hover();
await win.waitForTimeout(300);
const tip = await win.evaluate(() => !!document.querySelector(".s-tip .tip-title"));
await win.locator(".sidebar-item", { hasText: "文件" }).click();
await win.waitForSelector(".files-view", { timeout: 8000 });
await win.waitForTimeout(500);
await win.locator(".file-row").first().click({ button: "right" }).catch(() => {});
await win.waitForTimeout(300);
const menu = await win.evaluate(() => !!document.querySelector(".ctx-menu .ctx-menu-item.danger"));
await win.screenshot({ path: "shots/smoke-exe.png" });
console.log("packaged tooltip:", tip, "| packaged right-click menu:", menu);
await app.close();
rmSync(ud, { recursive: true, force: true });
console.log(tip && menu ? "SMOKE OK" : "SMOKE PARTIAL");
