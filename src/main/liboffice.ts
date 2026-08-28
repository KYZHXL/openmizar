import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

/** 探测 LibreOffice soffice 可执行文件。 */
export function findSoffice(): string | null {
  const explicit = process.env.OPENMIZAR_SOFFICE;
  if (explicit && existsSync(explicit)) return explicit;
  const paths = [
    "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
    "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
    "/c/Program Files/LibreOffice/program/soffice.exe",
  ];
  for (const p of paths) if (existsSync(p)) return p;
  return null; // 仅 PATH 名，运行时报错即提示未装
}

function run(bin: string, args: string[], timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || String(err)).slice(0, 300)));
      else resolve(stdout);
    });
  });
}

/** 用 LibreOffice 把 pptx 转成 pdf（逐像素还原的关键一步）。 */
export async function pptxToPdf(file: string): Promise<{ ok: boolean; pdf?: string; msg?: string }> {
  const so = findSoffice();
  if (!so) return { ok: false, msg: "需 LibreOffice（未安装）：无法逐像素还原 PPT，已用近似渲染" };
  const dir = await mkdtemp(join(tmpdir(), "mz-ppt-"));
  try {
    await run(so, ["--headless", "--convert-to", "pdf", "--outdir", dir, file], 180000);
    const base = basename(file).replace(/\.(pptx|ppt)$/i, "");
    const pdf = join(dir, `${base}.pdf`);
    if (existsSync(pdf)) return { ok: true, pdf };
    return { ok: false, msg: "LibreOffice 未产出 pdf" };
  } catch (e: any) {
    return { ok: false, msg: `LibreOffice 转 pdf 失败：${e?.message ?? e}` };
  } finally {
    // 保留 pdf（不清理）以便渲染；由调用方用后删除
  }
}
export async function recalcXlsx(file: string): Promise<{ recalc: boolean; msg: string }> {
  const so = findSoffice();
  if (!so) return { recalc: false, msg: "未检测到 LibreOffice：复杂公式无法真算，已用轻量引擎；请安装 LibreOffice 后再试" };
  const dir = await mkdtemp(join(tmpdir(), "mz-"));
  try {
    await run(so, ["--headless", "--convert-to", "xlsx", "--outdir", dir, file], 120000);
    const out = join(dir, basename(file));
    if (existsSync(out)) {
      await writeFile(file, await readFile(out));
      return { recalc: true, msg: "LibreOffice 已重算并回写" };
    }
    return { recalc: false, msg: "LibreOffice 未产出重算文件" };
  } catch (e: any) {
    return { recalc: false, msg: `LibreOffice 重算失败：${e?.message ?? e}` };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/* ============================================================
   轻量公式引擎（LibreOffice 不可用时的兜底）
   支持：+ - * / 、括号、数字、单元格引用(A1)、区域(A1:B3)、
   字符串、比较(> < >= <= = <>)、函数 SUM/AVERAGE/COUNT/MAX/MIN/IF
   ============================================================ */

type CellMap = Record<string, string | number>;

export function evalFormula(formula: string, cells: CellMap): number | string {
  let src = formula.trim().replace(/^=/, "");
  let pos = 0;
  try {
    const val = parseComparison();
    if (pos < src.replace(/\s+/g, "").length) throw new Error("trailing");
    return norm(val);
  } catch {
    return "#ERR";
  }

  function peek() { return src[pos] || ""; }
  function skipWs() { while (/\s/.test(peek())) pos++; }
  function take() { return src[pos++]; }

  function parseComparison(): any {
    skipWs();
    let v = parseExpr();
    skipWs();
    const m = src.slice(pos).match(/^(<=|>=|<>|<|>|=)/);
    if (m) {
      pos += m[1].length;
      skipWs();
      const r = parseExpr();
      const cmp = m[1];
      const res = cmp === ">" ? num(v) > num(r) : cmp === "<" ? num(v) < num(r) : cmp === ">=" ? num(v) >= num(r) : cmp === "<=" ? num(v) <= num(r) : cmp === "<>" ? num(v) !== num(r) : num(v) === num(r);
      return res ? 1 : 0;
    }
    return v;
  }

  function parseExpr(): any {
    skipWs();
    let v = parseTerm();
    while (["+", "-", "&"].includes(peek())) { const op = take(); const r = parseTerm(); v = op === "+" ? num(v) + num(r) : op === "-" ? num(v) - num(r) : str(v) + str(r); }
    return v;
  }
  function parseTerm(): any {
    skipWs();
    let v = parseFactor();
    while (["*", "/"].includes(peek())) { const op = take(); const r = parseFactor(); v = op === "*" ? num(v) * num(r) : num(v) / num(r); }
    return v;
  }
  function parseFactor(): any {
    skipWs();
    const c = peek();
    if (c === "(") { take(); const v = parseExpr(); skipWs(); take(); return v; }
    if (c === "-") { take(); return -num(parseFactor()); }
    if (c === '"') { take(); let s = ""; while (peek() && peek() !== '"') s += take(); take(); return s; }
    if (/[A-Za-z]/.test(c)) return parseFnOrRef();
    if (/[0-9.]/.test(c)) return parseNumber();
    return 0;
  }
  function parseNumber(): number {
    let s = "";
    while (/[0-9.]/.test(peek())) s += take();
    return parseFloat(s);
  }
  function parseRef(): string {
    let s = "";
    while (/[A-Za-z0-9]/.test(peek())) s += take();
    return s;
  }
  function parseFnOrRef(): any {
    const word = parseRef();
    skipWs();
    if (peek() === "(") {
      take();
      const args: any[] = [];
      skipWs();
      if (peek() !== ")") {
        args.push(parseArg());
        while (peek() === ",") { take(); args.push(parseArg()); }
      }
      skipWs(); take();
      return callFn(word.toUpperCase(), args);
    }
    return ref(word.toUpperCase());
  }
  function parseArg(): any {
    skipWs();
    const m = src.slice(pos).match(/^([A-Z]+\d+):([A-Z]+\d+)/);
    if (m) { pos += m[0].length; return range(m[1].toUpperCase(), m[2].toUpperCase()); }
    return parseComparison();
  }
  function range(a: string, b: string): number[] {
    const [c1, r1] = split(a); const [c2, r2] = split(b);
    const out: number[] = [];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { const v = ref(`${col(c)}${r}`); if (typeof v === "number") out.push(v); }
    return out;
  }
  function split(refStr: string): [number, number] {
    const m = refStr.match(/^([A-Z]+)(\d+)$/)!;
    return [colIdx(m[1]), parseInt(m[2])];
  }
  function colIdx(s: string): number { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
  function col(n: number): string { let s = ""; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
  function ref(r: string): any {
    const v = cells[r];
    if (v === undefined) return 0;
    return (typeof v === "string" && String(v).startsWith("=")) ? evalFormula(String(v), cells) : v;
  }
  function num(v: any): number { return typeof v === "number" ? v : parseFloat(v) || 0; }
  function str(v: any): string { return String(v); }
  function norm(v: any): number | string { return typeof v === "number" ? Math.round(v * 1e9) / 1e9 : v; }

  function callFn(name: string, args: any[]): any {
    const flat = args.flat();
    const nums = flat.filter((x) => typeof x === "number");
    switch (name) {
      case "SUM": return nums.reduce((a, b) => a + b, 0);
      case "AVERAGE": return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
      case "COUNT": return nums.length;
      case "MAX": return nums.length ? Math.max(...nums) : 0;
      case "MIN": return nums.length ? Math.min(...nums) : 0;
      case "IF": return truthy(args[0]) ? args[1] : (args[2] ?? 0);
      default: return "#NAME?";
    }
  }
  function truthy(v: any): boolean {
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string") {
      // 比较表达式如 A1>5 —— 这里参数已求值，IF 的简单布尔由比较预处理
      return v !== "" && v !== "FALSE" && v !== "0";
    }
    return !!v;
  }
}
