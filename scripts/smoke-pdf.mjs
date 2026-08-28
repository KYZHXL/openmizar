import { _electron } from "playwright";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PDFDocument } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";

// 冒烟：打包后的 exe 能启动并读取中文 PDF（pdfjs-dist 外部化后的运行时路径）
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const ud = mkdtempSync(join(tmpdir(), "mz-pdfsmoke-"));
const ws = join(ud, "workspace"); mkdirSync(ws, { recursive: true });

// 造一个含中文的 PDF 放进工作区
const doc = await PDFDocument.create(); doc.registerFontkit(fontkit);
const f = await doc.embedFont(await readFile("C:/Windows/Fonts/simhei.ttf"));
const pg = doc.addPage([400, 300]); pg.drawText("销售复盘报告 2025", { x: 30, y: 200, size: 18, font: f });
writeFileSync(join(ws, "销售复盘报告.pdf"), await doc.save());

let ok = false, note = "";
try {
  const app = await _electron.launch({
    executablePath: "release/win-unpacked/OpenMizar.exe",
    env: { ...process.env, OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud },
  });
  const win = await app.firstWindow();
  await win.waitForLoadState("domcontentloaded");
  await win.waitForSelector(".wb2", { timeout: 15000 });
  await win.locator(".sidebar-item", { hasText: "文件" }).click();
  await win.waitForSelector(".file-row", { timeout: 8000 });
  await win.locator(".file-row", { hasText: ".pdf" }).first().click();
  await win.waitForTimeout(1500);
  const txt = await win.evaluate(() => document.querySelector(".file-preview")?.textContent || "");
  ok = txt.includes("销售复盘报告");
  note = txt.slice(0, 60);
  await win.screenshot({ path: "shots/pdf-read.png" });
  await app.close();
} catch (e) { note = String(e.message).slice(0, 120); }
try { rmSync(ud, { recursive: true, force: true }); } catch {}
console.log("packaged PDF read:", ok ? "OK" : "FAIL", "|", note);
console.log(ok ? "PDFSMOKE OK" : "PDFSMOKE FAIL");
