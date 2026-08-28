# OpenMizar

> 开源 **Agent 工作台** —— 把 AI 从聊天问答升级为可自主完成复杂多步骤任务的工作环境。
> 架构信奉 **「一切皆插件」**（对齐 DeepSeek Harness）：模型、工具、Agent Loop、记忆、乃至 UI 面板全部是插件，核心只是一个薄 harness。

**桌面形态**：Windows GUI，双击 `.exe` 即开（Electron + electron-builder，自带 Chromium）。

---

## 它解决什么

个人/团队需要一个统一操作入口，集成：**任务拆解 · 多智能体调度 · 工具调用 · 记忆管理 · 执行监控 · 成果交付**。
工作台的核心是**展示工作内容**——某个智能体交付的**成品现场**（hero / 数据看板 / 文档 / diff / 测试 / 发布）在左侧点亮，对话在右侧，另有一个 Antigravity 式 **Manage 舰队**模式一屏铺开并行舰队。

## 架构：一切皆插件

```
┌────────────────────────── Electron（Node）─────────────────────┐
│ Main 进程（esbuild → out/）                                     │
│  · harness core：PluginRegistry / EventBus / Orchestrator        │
│  · 后端插件：model·agent·tool·memory（见下方清单）                 │
│  · preload contextBridge → window.openmizar                        │
│        ▲ typed IPC (harness:command / harness:event)             │
│ Renderer 进程（Vite 单文件 dist/index.html）                      │
│  · UI 面板插件：workbench / manage-fleet / terminal               │
└──────────────────────────────────────────────────────────────────┘
```

- **薄 harness 核心**只做：插件发现/装载（`generated.registry.ts` 显式注册清单）、事件总线、编排器（跑 Agent Loop、扇出到 tool/memory）、到 UI 的类型化 IPC 桥。**核心不纳入任何具体模型/策略/工具/面板。**
- **每条插件**都是独立目录（`manifest.json` + `index.ts`），只引用共享契约（`src/shared/contracts.ts`）。新增插件 = 放一个目录 + 在注册清单加一行。（后端插件当前编译期捆绑；注册表按 `register(manifest, factory)` 设计，将来可无缝换成文件系统扫描加载器。）
- **UI 面板**在 renderer 侧用 Vite `import.meta.glob` 自动发现 `src/renderer/panels/*/index.jsx`。

## 插件契约（`src/shared/contracts.ts`）
```ts
type PluginCategory = "model"|"agent"|"tool"|"memory"|"ui-panel";
interface PluginManifest { id; name; version; category; entry; capabilities?; deps?;
  model?{baseURL;defaultModel;needsKey}; agent?{loop:"single"|"multi";default?};
  panel?{mount:"workbench"|"manage"|"dock";title?;icon?;order?} }
// 各类别接口：ModelAdapter.streamChat / Tool.spec+run / AgentLoop.run / MemoryBackend / UIPanel.component
```
事件流 `HarnessEvent`：`MissionStarted / AgentCreated / AgentStarted / AgentToken / AgentToolCall / ToolExecuted / SubtaskState / AgentStatus / DeliverableUpdated / AgentBlocked / AgentCompleted / Log`。

## 已装插件
| 类别 | id | 说明 |
|---|---|---|
| model | `@openmizar/model-sim` | 离线「规则模型」：读 system/工具/消息返回真实 tool_call，无需 key（默认兜底） |
| model | `@openmizar/model-ds` | DeepSeek OpenAI 兼容（配 key 自动缺省，设置面板可「测试连接」） |
| agent | `@openmizar/agent-planner` | ⭐ 真实任务拆解：目标 → 结构化计划（agents + 任务图）；真模型 JSON 或规则化启发式 |
| agent | `@openmizar/agent-multi` | ⭐ 真实多智能体调度：按依赖图拓扑、就绪并行执行 |
| agent | `@openmizar/agent-single` | 单智能体任务循环（复用共享 runAgentTask，接记忆） |
| tool | `@openmizar/tool-fs` | ⭐ 工作区真实文件读写/搜索（智能体产出真实内容 → 真实交付） |
| tool | `@openmizar/tool-office` | ⭐ **办公件工具**：真实读写/创建/编辑 Word(.docx)/Excel(.xlsx)/PPT(.pptx)/PDF(.pdf)，基础 `docx`+`mammoth`、`exceljs`、`pptxgenjs`、`pdf-lib`+`pdfjs`；含 docx 原生批注/跟踪修订、pdf 表单、模板引擎、xlsx 重算 |
| tool | `@openmizar/tool-ocr` | ⭐ **多语言 OCR**（`tesseract.js`，chi_sim+eng），扫图片/扫描件 |
| tool | MCP 动态工具 `mcp_<server>_<tool>` | ⭐ **MCP 外部工具生态**：配置 `mcpServers`，用 `@modelcontextprotocol/sdk` 连 stdio 服务器，工具动态注册成原生工具 |
| tool | `@openmizar/tool-knowledge` | 智能体可检索知识库 |
| 桥 | `liboffice` | ⭐ LibreOffice 桥：xlsx 真重算、PPT→PDF 逐像素还原（需装 LibreOffice） |
| tool | `@openmizar/tool-write` / `tool-read` | 产物库写入/读取 |
| tool | `@openmizar/tool-shell` | 白名单命令，绝不任意 shell |
| tool | `@openmizar/tool-agent-designer` | 主控自设计子智能体：产 AgentSpec 并即时扩编舰队 |
| memory | `@openmizar/memory-json` | 智能体记忆 + 项目/历史/知识库持久化（userData/*.json） |
| ui-panel | `workbench` / `manage-fleet` / `terminal` / `projects` / `history` / `knowledge` / `toolbox` / `files` | 成品现场 / 舰队 / 终端 / 项目 / 历史 / 知识库 / 工具箱 / 文件预览 |

## 真实运行（已落地）
- 任务启动 → **planner 拆解**出计划 → **dispatcher 按依赖并行调度** → 各智能体用真工具（`tool-fs` 写工作区）执行 → **记忆**写入/检索（`memory-json`）→ **真实交付**（中央渲染智能体真实写出的内容，`PayloadArt`）。
- 项目/历史/知识库/文件 全部持久化到 `userData`，办公室面板（项目/历史/知识库/工具箱）显示真实数据；快捷工具按模板起一次性 agent 真跑。
- **接真模型**：设置面板选 DeepSeek 填 key（或将 `OPENMIZAR_DS_API_KEY` 写入环境/`)`，`model.default` 自动指向 `model-ds`；`测试连接` 验证连通。无 key 时 `model-sim` 用同一套真实机制端到端可跑。

## 运行 / 构建 / 打包
```bash
npm install
npm run dev          # 开发：vite + electron（HMR）
npm run build        # 编 main(esbuild→out/) + renderer(vite→dist/)
npm run verify       # Playwright Electron 端到端（sim 模型，无需 key）
npm run dist         # 产出 release/OpenMizar-0.1.0-portable.exe（单文件便携）
npm run dist:installer   # 产 NSIS 安装包
```
> **网络/镜像**：`npm install` 会下载 Electron 二进制（约 100MB）。若 GitHub 拉不动，设
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 和
> `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`。
> **注意**：本机 npm 启用了 `allow-scripts` 策略，会跳过 electron/esbuild 的 postinstall。`npm install` 后若报
> “Electron failed to install correctly”，手动补下二进制：
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js`。

## 接真模型
配 `OPENMIZAR_DS_API_KEY`（可加 `OPENMIZAR_DS_BASE_URL` / `OPENMIZAR_DS_MODEL`），或在
`userData/config.json` 的 `model["@openmizar/model-ds"]` 填 `apiKey/baseURL/model`。默认仿真模型，不填 key 也能完整跑通全流程。

## 目录
```
src/shared/      契约（manifest + 各类别接口 + 事件/命令/IPC）
src/main/        index/window/preload/ipc/config + harness/{event-bus,plugin-registry,orchestrator,generated.registry}
src/main/plugins/  后端插件（model/agent/tool/memory）
src/renderer/    main.tsx + styles.css + state/{store,seed} + shared/{ui,Artifacts} + shell/AppShell + panels/{workbench,manage-fleet,terminal}
scripts/         build-main.mjs · dev.mjs · verify.mjs
```
