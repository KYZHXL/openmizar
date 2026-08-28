import { _electron } from "playwright";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const ud = mkdtempSync(join(tmpdir(), "mz-eco-smoke-"));
let p = 0, f = 0; const ok = (n, c) => { if (c) { p++; console.log("  ✓", n); } else { f++; console.log("  ✗", n); } };
const app = await _electron.launch({ executablePath: "release/win-unpacked/OpenMizar.exe", env: { ...process.env, OPENMIZAR_MODEL: "@openmizar/model-sim", OPENMIZAR_USER_DATA: ud } });
const win = await app.firstWindow();
await win.waitForLoadState("domcontentloaded"); await win.waitForSelector(".wb2", { timeout: 15000 });
const inv = (c) => win.evaluate((x) => window.openmizar.invoke(x), c);
// 模板
const r = await inv({ type: "createProject", title: "打包模板项目", templateId: "web" });
ok("打包exe：项目模板套用（返回阵容）", r.ok && (r.roster || []).includes("Aria"));
const sk = await inv({ type: "listSkills" });
ok("打包exe：模板技能生效", (sk || []).some((s) => s.name === "web-copy"));
// 导出/导入
const cx = await inv({ type: "createPlugin", plugin: { id: "plug-s", name: "分享", category: "tool", code: "export const factory={manifest:{id:'@openmizar/plug-s',name:'分享',version:'0.1.0',category:'tool',entry:'index.mjs'},create(){return{spec(){return{type:'function',function:{name:'plug-s',description:'x',parameters:{type:'object',properties:{},required:[]}}}},async run(){return{ok:true}}}}}" } });
const ex = await inv({ type: "exportPlugin", id: "@openmizar/plug-s" });
ok("打包exe：导出 zip", ex.ok && existsSync(ex.path));
const im = await inv({ type: "importPlugin", input: { name: "plug-s", base64: readFileSync(ex.path).toString("base64") } });
ok("打包exe：从 zip 安装", im.ok && im.id === "@openmizar/plug-s");
await app.close(); rmSync(ud, { recursive: true, force: true });
console.log(`\n==== 打包版生态冒烟：${p} / ${f} ====`);
