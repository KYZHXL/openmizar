import { _electron } from "playwright";
import { mkdirSync } from "node:fs";

mkdirSync("shots", { recursive: true });

const app = await _electron.launch({
  args: ["."],
  cwd: process.cwd(),
  env: { ...process.env, OPENMIZAR_SKIP_ONBOARD: "1", OPENMIZAR_MODEL: "@openmizar/model-sim" },
});
const win = await app.firstWindow();

await win.waitForLoadState("domcontentloaded");
await win.waitForSelector(".wb2", { timeout: 8000 });

// sim mission 会自动启动，舰队应被 populate
await win.waitForSelector(".fleet-rail .beacon", { timeout: 8000 });
// 真实交付（payload）渲染出来 → 中央真正展示智能体写出的内容
await win.waitForSelector(".stage-viewport .artifact .payload-art", { timeout: 30000 });

await win.screenshot({ path: "shots/workbench.png" });

// Manage 舰队
await win.locator(".mode-toggle button", { hasText: "Manage" }).click();
await win.waitForTimeout(600);
await win.screenshot({ path: "shots/manage.png" });

// 回到工作台发消息
await win.locator(".mode-toggle button", { hasText: "工作台" }).click();
await win.waitForTimeout(400);
await win.locator("textarea").fill("加一条「平均响应时间」指标。");
await win.locator(".send-btn").click();
await win.waitForTimeout(900);
await win.screenshot({ path: "shots/sent.png" });

// 设置面板
await win.locator('button[title="设置"]').click();
await win.waitForSelector(".settings", { timeout: 5000 });
await win.waitForTimeout(300);
await win.screenshot({ path: "shots/settings.png" });
await win.locator(".settings .icon-btn[title='关闭']").click().catch(() => {});

// 办公室面板
await win.locator(".sidebar-item", { hasText: "我的项目" }).click();
await win.waitForTimeout(500);
await win.screenshot({ path: "shots/projects.png" });
await win.locator(".sidebar-item", { hasText: "更多" }).click();
await win.waitForTimeout(400);
await win.locator(".drawer-item", { hasText: "知识库" }).click();
await win.waitForTimeout(500);
await win.screenshot({ path: "shots/knowledge.png" });
await win.locator(".drawer-item", { hasText: "智能体" }).click();
await win.waitForTimeout(500);
await win.screenshot({ path: "shots/agents.png" });
await win.locator(".drawer-item", { hasText: "收起" }).click();
await win.waitForTimeout(400);

// 文件面板（工作区应有 agent 产出的 office 文件）
await win.locator(".sidebar-item", { hasText: "文件" }).click();
await win.waitForSelector(".files-view", { timeout: 6000 });
await win.waitForTimeout(500);
await win.screenshot({ path: "shots/files.png" });
// 点开第一个文件预览
await win.locator(".file-row").first().click().catch(() => {});
await win.waitForTimeout(700);
await win.screenshot({ path: "shots/filepreview.png" });

await app.close();
console.log("VERIFY OK");
