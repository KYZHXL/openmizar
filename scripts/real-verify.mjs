import { _electron } from "playwright";
import { mkdirSync } from "node:fs";
mkdirSync("shots", { recursive: true });

const KEY = process.env.OPENMIZAR_DS_API_KEY || "";

const app = await _electron.launch({
  args: ["."],
  cwd: process.cwd(),
  env: { ...process.env, OPENMIZAR_DS_API_KEY: KEY, OPENMIZAR_DS_BASE_URL: "https://api.deepseek.com/v1", OPENMIZAR_DS_MODEL: "deepseek-chat" },
});
const win = await app.firstWindow();
win.on("console", (m) => { if (m.type() === "error") console.log("[console.error]", m.text()); });
win.on("pageerror", (e) => console.log("[pageerror]", e.message));

await win.waitForLoadState("domcontentloaded");
// 等真模型跑一段时间（LLM 较慢）：先等 plan/agents 出现
try {
  await win.waitForSelector(".fleet-rail .beacon", { timeout: 40000 });
} catch { console.log("beacons not yet; continuing"); }

// 等最多 ~140s 看真实模型推进到交付或产出文本
let artifact = "";
for (let i = 0; i < 56; i++) {
  const st = await win.evaluate(() => {
    const a = document.querySelector(".artifact");
    const cls = a ? [...a.children].map((c) => c.className) : [];
    const transcript = [...document.querySelectorAll(".dialog-body .txt")].map((e) => e.textContent).join(" ");
    const beacon = [...document.querySelectorAll(".fleet-rail .beacon")].map((b) => b.textContent.trim());
    const tools = [...document.querySelectorAll(".wb2-context .tool-chip")].map((e) => e.textContent.trim());
    return { cls, transcript: transcript.slice(0, 500), beacon, tools };
  });
  artifact = JSON.stringify(st);
  if (st.cls.some((c) => c.includes("payload") || c.includes("hero")) && st.transcript.length > 20) break;
  if (st.beacon.every((b) => b.includes("100%"))) break;
  await win.waitForTimeout(2500);
}
console.log("STATE:", artifact);

// 检查当前激活模型（getConfig）是否已切到 ds
const cfg = await win.evaluate(() => window.openmizar.invoke({ type: "getConfig" }));
console.log("ACTIVE MODEL:", JSON.stringify(cfg && cfg.model && cfg.model.default));

await win.screenshot({ path: "shots/real-workbench.png" });
await app.close();
console.log("REAL VERIFY DONE");
