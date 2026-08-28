import { Icon } from "./ui.jsx";
import { store } from "../state/store";

// 中央成品舞台：根据 agent.artifactType / 真实 payload 渲染「成品」
export function Artifact({ agent }) {
  const type = agent.artifactType;
  const hasPayload = !!agent.payload?.content;
  return (
    <div className="artifact" key={agent.id}>
      {hasPayload ? <PayloadArt payload={agent.payload} /> : (
        <>
          {type === "hero" && <HeroArt />}
          {type === "board" && <BoardArt />}
          {type === "doc" && <DocArt />}
          {type === "diff" && <DiffArt />}
          {type === "tests" && <TestsArt />}
          {type === "deploy" && <DeployArt />}
        </>
      )}
    </div>
  );
}

// 真实成品：渲染智能体确实写出的内容（真实机制交付）
export function PayloadArt({ payload }) {
  const { path, content, kind } = payload || {};
  // 办公件：直接渲染 HTML（docx→mammoth / xlsx→表 / pptx→页）
  if (kind === "office") {
    return (
      <div className="payload-art">
        <div className="payload-head">
          <span className="payload-badge">真实办公件</span>
          <span className="payload-path">{path}</span>
        </div>
        <div className="office-preview" dangerouslySetInnerHTML={{ __html: content || "" }} />
      </div>
    );
  }
  const lines = String(content || "").split("\n");
  return (
    <div className="payload-art">
      <div className="payload-head">
        <span className="payload-badge">真实交付</span>
        <span className="payload-path">{path || "deliverable"}</span>
        <span className="payload-size">{String(content || "").length} 字</span>
      </div>
      <div className="payload-body">
        {lines.map((line, i) => {
          const t = line.trim();
          if (t.startsWith("# ")) return <h2 key={i}>{t.slice(2)}</h2>;
          if (t.startsWith("> ")) return <blockquote key={i}>{t.slice(2)}</blockquote>;
          if (t.startsWith("- ")) return <li key={i}>{t.slice(2)}</li>;
          return <p key={i}>{line || " "}</p>;
        })}
      </div>
    </div>
  );
}

function PaperTop() {
  return (
    <div className="paper-topbar">
      <span className="pt-brand">Agent 工作台</span>
      <nav className="pt-nav">
        <b>工作台</b>
        <span>舰队</span>
        <span>记忆</span>
        <span>成果</span>
      </nav>
      <div className="pt-actions">
        <span className="chip" style={{ background: "#e9edf5", border: "none", color: "#39424f" }}>
          <Icon.lock style={{ width: 12, height: 12 }} /> 公开
        </span>
      </div>
    </div>
  );
}

function HeroArt() {
  return (
    <>
      <PaperTop />
      <div className="hero">
        <div className="eyebrow">Open-source · AI Co-pilot Workbench</div>
        <h1>
          把 AI 从 <span className="u">聊天问答</span> 升级为
          <br />
          可自主完成复杂任务的工作环境
        </h1>
        <p>
          Agent 工作台是面向个人与团队的统一操作入口：任务拆解、多智能体调度、工具调用、记忆管理、执行监控与成果交付，
          一屏看清每个智能体正在交付什么。
        </p>
        <div className="cta">
          <span className="btn-dark" role="button" tabIndex={0} onClick={() => store.designAgent("并行开展一个真实交付任务：官网建设说明", "", 2)} onKeyDown={(e) => e.key === "Enter" && store.designAgent("并行开展一个真实交付任务：官网建设说明", "", 2)}>开始协作</span>
          <span className="btn-ghostp">观看演示</span>
        </div>
        <div className="stats">
          <div className="stat">
            <div className="n">6</div>
            <div className="l">智能体并行</div>
          </div>
          <div className="stat">
            <div className="n">12,438</div>
            <div className="l">事件 / 5 分钟</div>
          </div>
          <div className="stat">
            <div className="n">94%</div>
            <div className="l">任务成功率</div>
          </div>
          <div className="stat">
            <div className="n">±1.4×</div>
            <div className="l">交付提速</div>
          </div>
        </div>
      </div>
    </>
  );
}

function BoardArt() {
  const bars = [42, 58, 50, 72, 66, 84, 78, 92, 74, 88, 64, 96];
  return (
    <div className="board">
      <div className="b-head">
        <span className="t">实时使用看板</span>
        <span className="s">window · 5m · 12,438 events</span>
        <span className="chip" style={{ marginLeft: "auto", background: "#181d29", border: "1px solid #262d3d" }}>
          <Icon.activity style={{ width: 12, height: 12, color: "var(--teal)" }} /> live
        </span>
      </div>
      <div className="b-metrics">
        {[
          { k: "Token 消耗", v: "482K", d: "+12.4%", up: true },
          { k: "任务成功率", v: "94", d: "+3.1%", up: true },
          { k: "阻塞智能体", v: "1", d: "docs", up: false },
        ].map((m) => (
          <div className="b-metric" key={m.k}>
            <div className="k">{m.k}</div>
            <div className="v">
              {m.v}
              <small>{m.k === "任务成功率" ? "%" : ""}</small>
            </div>
            <div className={`delta ${m.up ? "up" : "down"}`}>{m.up ? "▲" : "◆"} {m.d}</div>
          </div>
        ))}
      </div>
      <div className="b-charts">
        <div className="b-panel">
          <div className="p-title">任务吞吐 · 近 60 分钟</div>
          <div className="spark-bars">
            {bars.map((h, i) => (
              <i key={i} className={h > 85 ? "hi" : ""} style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        <div className="b-panel">
          <div className="p-title">智能体状态分布</div>
          <div className="donut-wrap">
            <div className="donut">
              <div className="dv">
                <div className="n">6</div>
                <div className="l">agents</div>
              </div>
            </div>
            <div className="legend">
              <div className="lg">
                <span className="dot" style={{ background: "var(--signal)" }} />运行中 <span className="v">4</span>
              </div>
              <div className="lg">
                <span className="dot" style={{ background: "var(--rose)" }} />阻塞 <span className="v">1</span>
              </div>
              <div className="lg">
                <span className="dot" style={{ background: "var(--teal)" }} />已完成 <span className="v">1</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DocArt() {
  return (
    <div className="docpreview">
      <div className="doctabs">
        {["README", "快速开始", "核心概念", "接入示例", "API 引用"].map((x, i) => (
          <span className={`dt${i === 0 ? " act" : ""}`} key={x}>{x}</span>
        ))}
      </div>
      <h2>Agent 工作台 —— 接入指南</h2>
      <div className="subline">把一个工作台交给你手里的智能体 · v1.0</div>
      <div className="block">
        <div className="bt"><span className="num">01</span>为什么要用工作台</div>
        <p>
          工作台把「拆任务、调度多个智能体、调用工具、记住上下文、盯着执行、交付成果」收拢到一个界面。
          你只管描述想做什么，它把工作拆成可并行的子任务，交给一排智能体去跑。
        </p>
      </div>
      <div className="block">
        <div className="bt"><span className="num">02</span>快速开始</div>
        <p>
          创建一次任务，工作台会自动拆解并派发。默认的调度器 <code>dispatcher</code> 会并行、合并依赖、
          在卡住时把子任务转派给合适角色。
        </p>
        <div className="callout">
          小提示：把大目标拆小、写清楚验收标准，能显著提高并行舰队的一次通过率。
        </div>
      </div>
    </div>
  );
}

function DiffArt() {
  const lines = [
    { t: "add", n: "18", s: "+", c: "import { defineTool } from \"@aw/core\";" },
    { t: "add", n: "19", s: "+", c: "const instruments = new Map();" },
    { t: "", n: "20", s: " ", c: "" },
    { t: "ctx", n: "21", s: " ", c: "export function registerTools(list) {" },
    { t: "del", n: "22", s: "-", c: "  list.forEach(t => tools[t.name] = t);" },
    { t: "add", n: "22", s: "+", c: "  list.forEach(t => instruments.set(t.name, t));" },
    { t: "", n: "23", s: " ", c: "}" },
    { t: "add", n: "24", s: "+", c: "" },
    { t: "add", n: "25", s: "+", c: "export function call(name, args) {" },
    { t: "add", n: "26", s: "+", c: "  const tool = instruments.get(name);" },
    { t: "add", n: "27", s: "+", c: "  if (!tool) throw new ToolNotFound(name);" },
    { t: "add", n: "28", s: "+", c: "  return tool.run(args);" },
    { t: "add", n: "29", s: "+", c: "}" },
  ];
  return (
    <div className="diff">
      <div className="dhead">
        <span className="f">src/instruments.ts</span>
        <span className="stat">+14 −1 · 81% 联调中</span>
      </div>
      {lines.map((l, i) => (
        <div className={`ln ${l.t}`} key={i}>
          <span className="no">{l.n}</span>
          <span className="sig">{l.s}</span>
          <span>{l.c}</span>
        </div>
      ))}
    </div>
  );
}

function TestsArt() {
  return (
    <div className="tests">
      <div className="summary">
        <div className="bigring">
          <div className="in">96%</div>
        </div>
        <div>
          <div className="st-title">端到端测试 · 46 / 48 通过</div>
          <div className="st-sub">2 条超时重试后通过 · 覆盖率 88%</div>
        </div>
      </div>
      {[
        { f: "e2e/dispatch.spec.ts", n: "18/18", ok: true },
        { f: "e2e/memory.spec.ts", n: "11/11", ok: true },
        { f: "e2e/tools.spec.ts", n: "10/12", ok: false },
        { f: "e2e/deliver.spec.ts", n: "7/7", ok: true },
      ].map((s) => (
        <div className="suite" key={s.f}>
          <div className="s-head">
            {s.f} <span className="n">· {s.n}</span> <span className="ms">{s.ok ? "passed" : "2 retried"}</span>
          </div>
          {!s.ok && (
            <>
              <div className="tc"><span className="st fail">✕</span> 超时分支：工具调用无返回时正确降级</div>
              <div className="tc"><span className="st pass">✓</span> 重试后通过 · retry 幂等</div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

function DeployArt() {
  return (
    <div className="deploy">
      <div className="d-status">
        <div className="d-check"><Icon.check style={{ width: 26, height: 26 }} /></div>
        <div>
          <div className="t">发布待命 · 灰度已锁定</div>
          <div className="s">5/5 前置交付完成后自动放行 · release/v1.0.0</div>
        </div>
      </div>
      <div className="release">
        <div className="r-head">
          v1.0.0 <span className="r-tag">Release Candidate</span>
        </div>
        <div className="r-body">
          <ul className="rlist">
            <li>多智能体并行舰队与调度器</li>
            <li>工具调用统一入口 /v1/instruments</li>
            <li>记忆管理 + 跨会话上下文</li>
            <li>执行监控与成果交付面板</li>
          </ul>
        </div>
      </div>
      <div className="env">
        {[
          { e: "staging", s: "已部署", ok: true },
          { e: "prod-5%", s: "灰度待命", ok: false },
          { e: "prod-100%", s: "未放行", ok: false },
        ].map((x) => (
          <div className="ev" key={x.e}>
            <div className="en">{x.e}</div>
            <div className="es" style={{ color: x.ok ? "var(--teal-deep)" : "var(--paper-dim)" }}>
              <span className="dot" style={{
                width: 8, height: 8, borderRadius: "50%",
                background: x.ok ? "var(--teal)" : "var(--paper-line)",
                display: "inline-block",
              }} />
              {x.s}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
