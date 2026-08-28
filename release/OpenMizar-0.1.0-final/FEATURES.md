# OpenMizar 全功能介绍书（务实版）

> 版本：v0.1.0-test ｜ 适用对象：想真正用它干活的用户 + 想搞懂它怎么运转的维护者
>
> 本文一切描述 **只讲当前真实实现**。不吹"能做"，只讲"现在能做什么、怎么做、产出什么、边界在哪"。

---

## 0. 它到底是什么

OpenMizar 是一个 **本地优先、一切皆插件、可自我生长** 的 AI 办公工作台（Electron + Windows 便携版）。
它解决一件事：**「我描述一句目标 → 它拆成多个并行子任务 → 派给一组专家智能体去跑 → 用真实工具干出真实、可打开、可用的文件」**。

设计的核心信条是"**真的做出来，而不是只给个接口**"——所以：
- 智能体产出的是**真实 .docx / .xlsx / .pptx / .pdf**，能被 Word / Excel 打开。
- 插件是**真的**会热加载并生效，能让工作台"长出"新能力。
- 界面上的入口**都真的能用**（没有"看着能点其实没反应"的死按钮）。

---

## 1. 快速上手（务实的 5 步）

1. **下载** `OpenMizar-0.1.0-portable.exe`，双击（免安装）。首次启动会弹 6 步新手引导，可跳过。
2. **先用仿真跑通**：出厂默认用内置仿真模型（离线、无需 key），描述一句目标，看舰队并行、看真实文件落地——**这一步不需要任何配置**。
3. **切到你自己的大模型**：右上角打开「设置 → 模型提供商」，选一家（如 DeepSeek / OpenAI / Moonshot / 千问 / Ollama / Anthropic…），粘贴 API Key，点「测试连接」看是否成功，再「保存配置」。
4. **建一个项目**：顶栏项目切换器 →「新建项目」，可选用模板（官网建设/数据看板/合同文档/自定义）。
5. **发一句目标**：在右下角输入框输入想做的事（如"写一份季度销售复盘文档"），进入 Enter 发送。舰队开始并行推进，左下/中央出现真实成品。

> 想一步到位？在「设置 → 任务」点「重新运行当前任务」会立刻用你刚选的模型重跑一遍。

---

## 2. 核心概念（它们到底是什么）

| 概念 | 真实含义 | 落盘在哪 |
|---|---|---|
| **项目** | 一个任务一个隔离工作区 | `userData/projects/<id>/`（workspace、记忆、历史、知识、插件全隔离） |
| **任务(Mission)** | 一次"目标→拆解→执行→交付"的完整运行 | 项目下的历史事件 |
| **智能体(Agent)** | 一个带角色/模型/工具的"专家"，并行执行子任务 | 运行时内存，由 planner 拆解产生 |
| **工具(Tool)** | 智能体真实调用的能力（写文件/办公件/检索/OCR…） | `plugins/tool-*/` |
| **模型(Model)** | 真正的 LLM 适配器（OpenAI 兼容 / Anthropic 原生 / 仿真） | `plugins/model-*` |
| **插件(Plugin)** | 一切皆插件的单元，五类：model/agent/tool/memory/ui-panel | `userData/plugins` 或 `项目/plugins` 或内建 |
| **技能(Skill)** | 业界标准 `SKILL.md`，智能体可调用的"规范/心法" | `userData/skills`、`.claude/skills`、`项目/skills` |

**最重要的一句话**：智能体是一圈真实的 `模型 → 工具` 循环——模型决定调用哪个工具、传什么参数，工具真正干活并返回结果，模型再决定下一步。**仿真模型离线也能跑通这条链**（它按规则调用工具），所以没有 key 也能看到端到端效果。

---

## 3. 功能详解（每个能力：是什么 / 怎么用 / 真实产出 / 边界）

### 3.1 模型 —— 兼容几乎所有 LLM API

**是什么**：两类适配器。
- **OpenAI 兼容适配器**（一套通用）：DeepSeek、OpenAI、Moonshot(Kimi)、通义千问、智谱GLM、SiliconFlow、OpenRouter、Ollama(本地)——它们都是 OpenAI 兼容端点，只差 baseURL / 模型名 / key。
- **Anthropic 原生适配器**：Claude Messages API（用 `tool_use`/`tool_result` 表达工具调用）。

**怎么用**：设置 → 模型提供商 → 选中一家（自动填 baseURL + 模型名 + 沿用已存 key）→ 可改 →「测试连接」→「保存配置」。

| 提供商 | 默认模型 | 需 key |
|---|---|---|
| 仿真(离线) | 内置 | 否 |
| DeepSeek | deepseek-chat | 是 |
| OpenAI | gpt-4o-mini | 是 |
| Moonshot(Kimi) | moonshot-v1-8k | 是 |
| 通义千问 | qwen-plus | 是 |
| 智谱GLM | glm-4-flash | 是 |
| SiliconFlow | Qwen/Qwen2.5-7B-Instruct | 是 |
| OpenRouter | anthropic/claude-3.5-sonnet | 是 |
| Ollama(本地) | llama3.2 | 否 |
| Anthropic | claude-sonnet-4-20250514 | 是 |
| 自定义 | 任意 | 视提供商 |

**真实产出**：选哪家，任务就真用哪家跑（`config.model.default` 指向对应适配器）。「测试连接」即时发一条消息验证，不落盘。

**边界**：Anthropic 原生适配器**按官方 API 实现且单元测试通过（请求/响应映射正确）**，但真机运行需要 Claude key——当前环境未用真实 Claude 实测（如实说明）。OpenAI 兼容系已用真实 DeepSeek 实测通过。

### 3.2 项目化工作区 + 项目模板

**是什么**：一个任务一个项目，文件/记忆/历史/知识/插件互不混淆；顶栏切换器即点即切。

**真实目录结构**：
```
AppData/Roaming/OpenMizar/
  projects.json                     # 全局项目索引（含当前活跃标记）
  projects/<id>/
    project.json
    workspace/                      # 智能体真实产出的文件
    memory.json / history.json / knowledge.json
    plugins/                        # 该项目专属插件
    skills/                         # 该项目专属技能(SKILL.md)
```

**怎么用**：
- 顶栏「项目切换器」→ 选项目或「新建项目」。
- 「新建项目」可选**模板**：内置 空白/官网建设/数据看板/合同文档，或你自己的自定义模板。
- 「我的项目」面板：点卡片即切换、右键删除；**模板库**区可「把当前项目存为模板」（录制它当前的 agent 阵容 + 技能 + 插件），形成自己的模板库。

**真实产出**：模板套用后，新项目里自动有了预置的 skill(`SKILL.md`) 和插件(`plugins/`)，新建任务时 agent 阵容也按模板来。

### 3.3 真实办公文件（Word / Excel / PPT / PDF）

每个能力都**真读写**文件、**真能在对应软件里打开**。

**Word (.docx)**
- 读/写/预览 ✓；中央交付活展示真实正文。
- **富文本自由编辑**：打开 docx → 点「编辑」→ tiptap 所见即所得 → 保存回 .docx。
- **原生批注**：ooxml 层真实 `w:comment`，生成"审阅副本"。
- **原生跟踪修订**：真实 `w:ins`/`w:delText`，Word 能看到修订痕迹。
- **模板引擎**：把 `{{占位符}}` 批量替换成真值，生成新 docx。
- 产出：`workspace/*.docx`、`*-commented.docx`、`*-tracked.docx`、`*-filled.docx`。

**Excel (.xlsx)**
- 读/写/预览；生成模板报表（`.xlsx` 文字、占位符）。
- **真公式**：模板里 `=B2-B3`、`=IF(B2>0,B2-B3,0)` 存成**真公式对象**，Excel 打开能算。
- **重算**：轻量公式引擎兜底（SUM/AVERAGE/COUNT/MAX/MIN/IF、区域、比较、四则）；装了 LibreOffice 则用 soffice 真重算回写。
- `editCell` 改单元格，公式联动。
- 产出：`workspace/*.xlsx`。

**PPT (.pptx)**
- 生成/读/预览（标题+要点页）。
- **像素级还原**：装了 LibreOffice 时 `soffice --headless --convert-to pdf` 逐像素转 PDF 再渲染；未装则用近似 PptxPlayer，优雅降级并明确提示。
- 产出：`workspace/*.pptx`。

**PDF**
- 生成/读/文本提取；**中文表单**：内嵌 CJK 字体（`@pdf-lib/fontkit` 已随包内置），`.pdf` 文本框/下拉框可**填写回写**（含中文）。
- **OCR**：tesseract.js，`chi_sim+eng`，traineddata 放 `userData/tessdata`，**首次联网下载、之后离线**。
- 产出：`workspace/*.pdf`（含已填写的表单）。

**重要边界（务实提醒）**：机器没装 LibreOffice 时——PPT 逐像素还原、复杂公式"真重算"会**自动降级**（近似/轻量引擎），界面会明确提示，不是静默失败。OCR 首次用需联网拉语言包。

### 3.4 一切皆插件 · 工作台能自己改自己

核心：**插件 = 一个目录**，含 `manifest.json` + 入口 `index.mjs`（纯 ESM，`export const factory = { manifest, create }`）+ 一个 `package.json` 声明 `type: module`。

- **插件工坊**（侧栏"插件工坊"）：选类别（tool/agent/model）→ 改模板代码 → 点「安装」→ **立即热加载生效**，智能体立刻能调用。
- **市场**：内置示例插件，一点安装。
- **导出 zip / 从 zip 安装**：插件可在项目间、人之间流转。
- **`tool-plugin-sdk`**：智能体也能"写一个插件装上"，让工作台自我生长——这是"自我改装"的真正入口。
- 插件是**项目级**的（`项目/plugins/`），切项目各用各的。

**最小插件长这样**（tool 类）：
```js
export const factory = {
  manifest: { id: "@openmizar/my-tool", name: "我的工具", version: "0.1.0", category: "tool", entry: "index.mjs" },
  create() { return { spec(){ return { type:"function", function:{ name:"my-tool", description:"回显", parameters:{ type:"object", properties:{ text:{ type:"string" } }, required:["text"] } } }; }, async run(args){ return { ok:true, data:{ echo:String(args.text??"") } }; } }; },
};
```

### 3.5 生态兼容（隔壁生态的东西能进来）

- **Agent Skills**：按业界标准 `SKILL.md`（frontmatter `name`/`description` + 正文），扫描 `userData/skills`、`.claude/skills`、`项目/skills`，每个技能成为智能体可调用的 `tool-skill(name)`（返回该技能的"规范"）。
- **DeepSeek-Harness（Cordis）插件**：扫描 `userData/dsh/*`，读 `export function apply(ctx, options)`，把 `ctx.tool / model / memory / agent / panel` 接缝映射成 OpenMizar 原生插件。
- **MCP**：配置 `config.mcpServers` 的 stdio server，boot 时连接，每个工具动态注册为 `mcp_<server>_<tool>`，智能体可直接用。
- **远程面板**：dsh/插件声明了 `remote` URL 的 ui-panel，渲染器用 iframe 桥接显示。

**边界**：MCP 需要你提供并配置一个真实 server；远程面板需要真实 URL；这些离线测试里靠"优雅降级/错误处理"验证，真正跑通要有外部依赖。

### 3.6 代码生成

独立大功能（侧栏"代码生成"）。
- 语言：Python / JavaScript / TypeScript / Shell / SQL。
- 描述需求 + 选语言 →「生成代码」→ **真模型出真代码**，写入工作区 `code-<名>.py` 等；**离线(sim)时给出保证可运行的脚手架**（会带"离线脚手架"徽标，诚实标注）。
- 动作：复制 / 在文件面板打开 / 运行（`.js/.py` 用 node/python 跑，10s 超时受限）。

### 3.7 工具集（智能体实际调用的"手"）

| 工具 | 实际能力 | 说明 |
|---|---|---|
| `tool-fs` | 读写/列表/搜索/删除工作区文件 | 白名单路径，杜绝越界 |
| `tool-office` | docx/xlsx/pptx/pdf 读、写、编辑、模板、批注、修订、表单、重算 | 办公主力 |
| `tool-skill` | 读取一个 SKILL.md 技能的"规程" | 技能入口 |
| `tool-knowledge` | 检索知识库文档 | 按项目隔离 |
| `tool-ocr` | 图片/扫描件文字识别 | 首用联网下语言包 |
| `tool-write` | 写"产物库"（内存） | 轻量 |
| `tool-shell` | **白名单命令**：`node --version`/`node -v`/`pwd`/`date`/`echo <text>` | **刻意不允许任意 shell**，这是安全边界 |
| `tool-plugin-sdk` | 智能体自装/卸/列插件 | 自我改装 |
| `tool-agent-designer` | 主控调用，设计/扩编子智能体 | 拆解的辅助 |

**安全边界（重要）**：`tool-shell` 绝不放行任意命令，只允许那几条白名单。要跑任意代码请走"代码生成 → 运行"这条显式、受限、10s 超时的通道。

### 3.8 界面与手感（信息架构）

主区（工作台）占据最大篇幅，一级只留高频核心：
- **左侧顶级（精简到 4 项）**：工作台 / 我的项目 / 文件 / **更多 ▸**；下方舰队 rail + 设置。侧栏顶部「**收起侧栏**」一键把主导航收成 66px **图标栏**（悬停出 tooltip），再点还原，平滑伸缩。
- **顶栏**：brand +「工作台 | Manage 舰队」模式切换 + 右侧（项目切换器 / Agent·工作中 / 用户菜单 / 设置齿轮）。去掉了与左侧重复的平铺导航。
- **工作台 = 展示台 + 一条对话**：左栏是 **展示台**，最大化呈现智能体的真实产出（Word/Excel/PPT/PDF 或文档、看板、代码 diff）；右栏只剩 **一条窄对话条**（消息 + 输入框），**对话条头部有直接收拢钮**；顶栏另有「收起对话 / 收起展台」一键折叠按钮——收起对话即把展示台撑满成**大展示台**，收起展台则专注对话；两侧互斥，不会同时收起，收/放都带平滑伸缩动画。工具栏（常用智能体/快捷工具/最近文件）不再挤占右栏。
- **二级抽屉**：点「更多 ▸」右侧滑出，**蓝白配色**跟随主题，收纳低频面板——**智能体**(描述目标→交给智能体；**常用智能体模板、技能**都在这里，不再占工作台右栏) / 代码生成 / 插件工坊 / 知识库 / 历史记录。
- **设置（分类视图）**：模型 / 项目(含模板库) / 插件管理 / 技能 / 关于·导入导出，避免二级资源浪费。
- **手感丝滑**：全局过渡（抽屉淡入+右滑、面板 fade-up、按钮按压/悬停、工作台两栏 width 伸缩）+ `will-change` 合成层 + 键盘焦点；`Ctrl+N` 新建任务、`⌘K` 聚焦工作台**消息输入框**；新手引导（首启 6 步）。
- 工作台内的"笔记 / 文档 / 表格 / 任务"等 tab 与入口，对应跳转到对应一级或抽屉。

---

## 4. 真实使用示例（务实走查）

**场景 A · 写一份周报**
项目切换器 → 新建项目（选"文档"模板）→ 目标："写本周销售复盘做成 Word" → 智能体产出 `workspace/*.docx` → 打开文件面板预览 → 点「编辑」微调 → 保存回 docx。想更快？在工具箱点"文档总结"快捷工具，给出内容直接出 docx。

**场景 B · 季度数据出报表**
工具箱"表格处理" → 粘贴 `季度销售额: Q1=100,Q2=150…` → 智能体写 `.xlsx` → 文件面板打开 → 套用"报表"模板（含 `=B2-B3`、`=IF(...)`）→ 点「重算公式」算结果。

**场景 C · 合同审阅**
文件面板打开合同 docx → 点「批注」（生成原生 `w:comment` 的审阅副本）、点「修订」（生成 `w:ins/delText` 的跟踪修订件）→ 用模板引擎"套用合同模板"。

**场景 D · 一份 PPT**
工具箱/agent 产出 `.pptx` → 文件面板「像素级渲染」：装了 LibreOffice 则真像素还原，没装则提示并用近似。

**场景 E · 生成并运行代码**
代码生成 → 描述"写个打印九九乘法表的函数"，选 Python → 生成 → 点「运行」看输出。

**场景 F · 给工作台加个自己的插件**
插件工坊 → 选 tool → 改一个名字 → 「安装」→ 智能体立刻能调用；点「导出」得到 zip，可分享；别人「从 zip 安装」就用起来。

---

## 5. 诚实能力边界（务实清单）

这些**不是 bug**，是当前版本的如实边界，请按此预期使用：
1. **无 LibreOffice**：PPT 像素级还原、复杂公式真重算 → 自动降级（近似 / 轻量引擎），不静默失败。
2. **OCR 首用需联网**下载语言包，之后离线；且需要图片载体。
3. **MCP / 远程面板**：需你提供并配置真实 server / URL 才能跑通。
4. **删除为一步式**：删除项目/模板/文件无二次确认弹层（仅右键"不可恢复"提示），请慎点。
5. **Anthropic 原生适配器**：按官方 API 实现 + 单测通过，真机需 Claude key（当前未实测）。
6. **文件面板 listFiles 非递归**：只列工作区顶层文件。系统产生的文件都写在根目录所以可见；如有子目录产物请留意。
7. **`tool-shell` 是白名单**：只允许 echo/pwd/date/node --version，不能跑任意 shell（安全边界）。
8. **界面以成品为主、对话在右侧**：这是刻意设计；`Manage` 模式才是 agent 交互主视角。

---

## 6. 给维护者的实用信息

**架构一览**（`openmizar/`）：
```
src/main/                # 主进程：orchestrator(调度核心)、config、projects、providers、skills、liboffice、mcp、compat/dsh
  plugins/               # 一切皆插件（model/agent/tool/memory…）
  harness/               # plugin-registry、plugin-loader(热装载)、orchestrator
src/renderer/            # React 界面：shell(AppShell/Settings/Onboarding)、panels、shared(fx 手感层)、state(store)
src/shared/              # 契约 contracts.ts / events.ts
scripts/                 # 全部测试 + 构建脚本
promo.html               # 宣传PV（单文件）
```

**npm 脚本**：
- `npm run dev` / `npm run build` / `npm run dist`（打包便携版）
- `npm run verify`（构建 + 标准冒烟）
- `npm run test:all` —— 一键全量验收：API兼容 13 · 单元 17 · 办公 32 · GUI 24 · 功能 14 · 生态 18 · 手感 7 · 代码生成 8 · 调用矩阵 40
- `npm run test:real`（真模型管线，需 key）；`npm run dist` 打包。

**打发行版注意（踩过的坑）**：
- `electron-builder.yml` 必须 `win.signAndEditExecutable: false`，否则会去 pull winCodeSign 并在无管理员权限下因符号链接失败。
- 图标要手动 rcedit **内层** `win-unpacked/OpenMizar.exe`（`--set-icon build/icon.ico`），**不要**碰便携壳自己。
- 打包前先 `taskkill /F /IM electron.exe`、杀掉 `OpenMizar.exe`，否则 `d3dcompiler_47.dll` 被占用报 "Access is denied"。
- `npm run dist` 是 `--win portable`；如果它连带触发 nsis 而失败，就用 `npx electron-builder --win portable` 单独打包。

---

## 7. 上报 / 反馈

遇到问题，请带上：**所用模型提供商 + 一句目标 + 工作台/终端里出现的事件日志（终端的"事件日志"区）+ 是否装了 LibreOffice**。
这些都直接关系到问题定位（离线/降级/缺外部依赖，往往是"看起来没反应"的真实原因）。

---

*本文档随 v0.1.0-test 发布，描述的每个能力均来自当前真实实现并被自动化验收覆盖（见第 6 节测试矩阵）。*
