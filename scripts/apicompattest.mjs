import { build } from "esbuild";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/* ============================================================
  API 兼容测试：Anthropic 原生适配器映射 + 提供商注册表。
  - 用 stub fetch 验证请求体(messages/tool_use/tool_result/tools)
   与产出事件(token/tool_call)正确。
  - providers 列表齐全。
  ============================================================ */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const require = createRequire(import.meta.url);
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log("  ✓", n); } else { fail++; console.log("  ✗", n); } };

await build({ entryPoints: ["src/main/plugins/model-anthropic/index.ts"], bundle: true, format: "cjs", platform: "node", target: "node18", outfile: "out/test-anth.cjs", logLevel: "silent" });
const { AnthropicModel } = require(join(root, "out/test-anth.cjs"));

let sent;
global.fetch = async (url, opts) => {
  sent = { url, body: JSON.parse(opts.body), headers: opts.headers };
  return { ok: true, json: async () => ({ content: [{ type: "text", text: "你好世界" }, { type: "tool_use", id: "tu1", name: "my-tool", input: { a: 1 } }] }) };
};
const m = new AnthropicModel("sk-test", "https://api.anthropic.com", "claude-sonnet-4");
const events = [];
const wantStream = m.streamChat({
  model: "x",
  messages: [
    { role: "user", content: "你好" },
    { role: "assistant", content: "", toolCalls: [{ id: "t0", name: "prev", args: { z: 2 } }] },
    { role: "tool", toolCallId: "t0", content: "{ok:true}" },
  ],
  tools: [{ type: "function", function: { name: "my-tool", description: "d", parameters: { type: "object", properties: { a: { type: "number" } }, required: ["a"] } } }],
});
for await (const e of wantStream) { events.push(e); }

ok("URL 指向 /v1/messages", sent.url.endsWith("/v1/messages"));
ok("Anthropic 版本头", sent.headers["anthropic-version"] === "2023-06-01");
ok("请求体含 tools & input_schema", sent.body.tools?.[0]?.input_schema?.properties?.a?.type === "number");
const hasToolResult = (sent.body.messages || []).some((mq) => mq.content?.some((c) => c.type === "tool_result" && c.tool_use_id === "t0"));
ok("tool_result 回填正确", hasToolResult);
const hasToolUse = (sent.body.messages || []).some((mq) => mq.role === "assistant" && mq.content?.some((c) => c.type === "tool_use" && c.id === "t0"));
ok("assistant tool_use 块正确", hasToolUse);
ok("产出 text 事件", events.some((e) => e.type === "token" && e.delta === "你好世界"));
const tc = events.find((e) => e.type === "tool_call");
ok("产出 tool_call 事件", tc && tc.call.id === "tu1" && tc.call.name === "my-tool" && tc.call.args.a === 1);
ok("产出 done 事件", events.some((e) => e.type === "done"));
// baseURL 前缀
let seen; global.fetch = async (u, o) => { seen = { u, o }; return { ok: true, json: async () => ({ content: [] }) }; };
process.env.OPENMIZAR_ANTHROPIC_BASE_URL = "https://proxy.example.com";
const m2 = new AnthropicModel("k", process.env.OPENMIZAR_ANTHROPIC_BASE_URL, "claude");
for await (const _ of m2.streamChat({ model: "x", messages: [{ role: "user", content: "hi" }] })) {}
ok("支持自定义 baseURL（代理）", seen.u.startsWith("https://proxy.example.com/v1"));

console.log("\n[提供商注册表]");
await build({ entryPoints: ["src/main/providers.ts"], bundle: true, format: "cjs", platform: "node", target: "node18", outfile: "out/test-prv.cjs", logLevel: "silent" });
const { MODEL_PROVIDERS, ANTHROPIC_ADAPTER, OPENAI_ADAPTER } = require(join(root, "out/test-prv.cjs"));
ok("≥8 个提供商预设", MODEL_PROVIDERS.length >= 8);
ok("含 Anthropic(原生)", MODEL_PROVIDERS.some((p) => p.id === "anthropic" && p.adapterId === ANTHROPIC_ADAPTER));
ok("含 DeepSeek/OpenAI/Ollama 等 OpenAI 兼容", ["deepseek", "openai", "ollama", "moonshot", "dashscope", "zhipu"].every((x) => MODEL_PROVIDERS.some((p) => p.id === x)));
ok("openai 类都路由到通用兼容适配器", MODEL_PROVIDERS.filter((p) => p.kind === "openai").every((p) => p.adapterId === OPENAI_ADAPTER));

console.log(`\n==== API 兼容测试: ${pass} 通过 / ${fail} 失败 ====`);
process.exit(fail ? 1 : 0);
