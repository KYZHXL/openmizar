import { build } from "esbuild";

console.log("[build:main] 用 esbuild 打包 main + preload（含全部后端插件）→ out/");
build({
  entryPoints: ["src/main/index.ts", "src/main/preload.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  outdir: "out",
  outbase: "src/main",
  outExtension: { ".js": ".cjs" },
  external: ["electron", "html-docx-js", "pdfjs-dist"],
  tsconfig: "tsconfig.json",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "info",
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
