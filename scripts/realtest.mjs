import { _electron } from "playwright";
import { mkdirSync, readdirSync, statSync, readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/* ============================================================
  真实模型管线验证：用 DeepSeek（真实 LLM）跑一个「真实设计的小项目」。
  用独立临时工作目录，确保工作区里只有本次真实任务的产出。

  验证点：
   1. 真 planner 成功设计出并行子智能体（舰队 ≥2）；
   2. 智能体调用真实工具（工作区出现 .docx/.xlsx 等真实办公件）；
   3. 产出真实办公件，内容为真实生成文本（非占位/模板残留）；
   4. 中央交付舞台真实渲染 payload（至少一个智能体）。
  ============================================================ */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);

const KEY = process.env.OPENMIZAR_DS_API_KEY || "";
const userData = mkdtempSync(join(tmpdir(), "mz-real-"));
mkdirSync(join(userData, "workspace"), { recursive: true });

let pass = 0, fail = 0;
const assert = (n, c, extra = "") => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("[R1] 真实模型启动（DeepSeek · 隔离工作区）");
let app, win;
try {
  app = await _electron.launch({
    args: ["."],
    cwd: root,
    env: {
      ...process.env,
      OPENMIZAR_MODEL: "@openmizar/model-ds",
      OPENMIZAR_SKIP_ONBOARD: "1",
      OPENMIZAR_DS_API_KEY: KEY,
      OPENMIZAR_DS_MODEL: "deepseek-chat",
      OPENMIZAR_USER_DATA: userData,
    },
  });
  win = await app.firstWindow();
  win.on("pageerror", (e) => { fail++; console.log("  ✗ [pageerror]", e.message.slice(0, 160)); });
  await win.waitForLoadState("domcontentloaded");
  await win.waitForSelector(".wb2", { timeout: 20000 });
  assert("渲染层就绪", true);
} catch (e) { console.log("  ✗ 启动失败:", e.message); console.log(`\n==== 真模型管线：${pass} 通过 / ${fail} 失败 ====`); process.exit(1); }

const statuses = () => win.evaluate(() =>
  [...document.querySelectorAll(".fleet-rail .beacon")].map((b) => ({
    name: b.querySelector(".b-name")?.textContent,
    role: b.querySelector(".b-role")?.textContent,
    pct: b.querySelector(".b-pct")?.textContent,
    status: b.querySelector(".lamp")?.className.replace("lamp", "").trim(),
  }))
);

console.log("[R2] 真实 planner 设计并行子智能体…");
const t0 = Date.now();
let beacons = [], allDone = false;
while (Date.now() - t0 < 240000) {
  await sleep(2500);
  beacons = await statuses();
  if (beacons.length >= 1 && beacons.every((b) => b.status === "done")) { allDone = true; break; }
}
await sleep(1200);
console.log(`[R3] 汇总 · 用时 ${Math.round((Date.now() - t0) / 1000)}s · ${beacons.length} 个智能体`);
beacons.forEach((b) => console.log(`      ${b.name}(${b.role}) → ${b.status} ${b.pct}`));
assert("设计出 ≥2 个并行子智能体", beacons.length >= 2);
assert("全部智能体完成任务（done）", allDone && beacons.length >= 2);

// 遍历舰队，收集真实工具调用 + 交付 payload 渲染
let sawOffice = false, sawPayload = false;
const beaconN = await win.evaluate(() => document.querySelectorAll(".fleet-rail .beacon").length);
for (let i = 0; i < beaconN; i++) {
  await win.evaluate((idx) => document.querySelectorAll(".fleet-rail .beacon")[idx]?.click(), i);
  await sleep(700);
  const chips = await win.evaluate(() => [...document.querySelectorAll(".wb2-context .tool-chip")].map((c) => c.textContent));
  if (chips.some((c) => /tool-(office|fs)/.test(c))) sawOffice = true;
  if (await win.evaluate(() => !!document.querySelector(".stage-viewport .artifact .payload-art"))) sawPayload = true;
}
assert("出现真实 office/fs 工具调用", sawOffice);

// 隔离项目工作区里的真实产出
let ws = join(userData, "workspace");
try { ws = (await win.evaluate(() => window.openmizar.invoke({ type: "getConfig" })))?.workspaceDir || ws; } catch {}
const realFiles = readdirSync(ws).filter((f) => /\.(docx|xlsx|md|html|txt)$/i.test(f))
  .map((f) => ({ name: f, size: statSync(join(ws, f)).size, mtime: statSync(join(ws, f)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime);
console.log("      工作区产出:", realFiles.map((f) => `${f.name}(${f.size}B)`).join(", ") || "(无)");
assert("工作区落盘真实办公件", realFiles.length >= 1);

let realContent = "";
if (realFiles.length) {
  const f = realFiles[0];
  if (/\.(md|txt|html)$/i.test(f.name)) {
    realContent = readFileSync(join(ws, f.name), "utf8");
  } else {
    try {
      const JSZip = (await import("jszip")).default;
      const zip = await JSZip.loadAsync(readFileSync(join(ws, f.name)));
      const xml = await zip.file("word/document.xml")?.async("string");
      realContent = xml ? xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") : "";
    } catch { realContent = "(二进制办公件已落盘)"; }
  }
}
if (realContent) {
  console.log("      交付内容预览:", realContent.slice(0, 260));
  assert("交付内容为真实生成文本", realContent.length >= 12 && !/{{/.test(realContent));
}
assert("中央交付舞台真实渲染 payload", sawPayload);

await win.screenshot({ path: "shots/realtest-done.png" });
try { rmSync(userData, { recursive: true, force: true }); } catch {}
try { await app.close(); } catch {}

console.log(`\n==== 真模型管线：${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
