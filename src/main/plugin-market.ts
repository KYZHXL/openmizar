/* ============================================================
  插件市场 —— 可浏览、一键安装的插件目录（生态入口）。
  MVP：内置一批示例插件 + 扫描 userData/plugin-market/*.zip。
  之后可扩展为远程索引（fetch 一个 JSON 列表 → 下载 zip → 安装）。
  ============================================================ */

export interface MarketPlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  category: "tool" | "agent" | "model";
  code: string;
}

const toolFactory = (id: string, name: string, desc: string, body: string) => `export const factory = {
  manifest: { id: "@openmizar/${id}", name: "${name}", version: "0.1.0", category: "tool", entry: "index.mjs" },
  create() {
    return {
      spec() {
        return { type: "function", function: { name: "${id}", description: "${desc}", parameters: { type: "object", properties: { input: { type: "string", description: "输入" } }, required: ["input"] } } };
      },
      async run(args) { return { ok: true, data: { output: ${body} } }; },
    };
  },
};`;

export const PLUGIN_MARKET: MarketPlugin[] = [
  {
    id: "mkt-calc",
    name: "快速计算器",
    version: "0.1.0",
    category: "tool",
    description: "对一组数字求和/求均值，适合表格类任务。",
    code: toolFactory("mkt-calc", "快速计算器", "把逗号分隔的数字求和。", `(() => { const n = String(args.input ?? "").split(/[,，\\s]+/).map(Number).filter((x) => !isNaN(x)); const sum = n.reduce((a, b) => a + b, 0); return { sum, avg: n.length ? sum / n.length : 0, count: n.length }; })()`),
  },
  {
    id: "mkt-bi",
    name: "中英对照",
    version: "0.1.0",
    category: "tool",
    description: "生成中英双语对照，适合文档/合同。",
    code: toolFactory("mkt-bi", "中英对照", "把输入整理成中英对照要点。", `"【EN】" + String(args.input ?? "") + "\\n【中文】" + String(args.input ?? "")`),
  },
  {
    id: "mkt-todo",
    name: "待办整理",
    version: "0.1.0",
    category: "tool",
    description: "把散乱事项整理成带优先级的待办列表。",
    code: toolFactory("mkt-todo", "待办整理", "把输入整理成待办列表。", `String(args.input ?? "")`),
  },
];

export function getMarketPlugin(id: string): MarketPlugin | undefined {
  return PLUGIN_MARKET.find((p) => p.id === id);
}
