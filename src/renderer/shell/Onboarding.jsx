import { useState } from "react";
import { Icon } from "../shared/ui.jsx";
import { store } from "../state/store";

/* ============================================================
  新手引导 —— 首次启动的欢迎引导（可跳过；完成后不再出现）。
  ============================================================ */

const STEPS = [
  {
    key: "welcome",
    icon: "sparkle",
    title: "欢迎使用 OpenMizar",
    body: "开源 AI 办公工作台。把 AI 从「聊天问答」升级为可自主完成复杂多步骤任务的工作环境——拆任务、并行智能体、调工具、管记忆、交付成果，一屏搞定。",
  },
  {
    key: "workbench",
    icon: "workbench",
    title: "工作台 · 成品与舰队",
    body: "中央展示智能体写出的「真实成品」；左侧舰队是并行智能体，随时看进度、工具调用与交付类型。一个目标会被拆成多个专家智能体并行推进。",
  },
  {
    key: "projects",
    icon: "folder",
    title: "多项目 · 一个任务一个项目",
    body: "每个项目独立保存文件 / 记忆 / 历史 / 插件。顶栏「项目切换器」即点即切，还能用模板一键套用「智能体阵容 + 技能 + 插件」。",
  },
  {
    key: "office",
    icon: "document",
    title: "真正的办公件",
    body: "智能体会产出真实可打开的 Word / Excel / PPT / PDF：Word 富文本编辑 + 原生批注/修订、Excel 真公式可重算、中文 PDF 表单、多语言 OCR。",
  },
  {
    key: "plugins",
    icon: "code",
    title: "一切皆插件 · 工作台自己改自己",
    body: "插件工坊：写一个插件立即生效；市场一键安装；导出/导入 zip 分享；还能让智能体帮你在工作台里加新能力。兼容 Agent Skills 与 DeepSeek-Harness 插件。",
  },
  {
    key: "start",
    icon: "activity",
    title: "开始使用",
    body: "想跑真实模型？在 设置 → DeepSeek 填一个 API Key 即可；不填则用内置仿真模型离线跑通全流程。现在就开始吧。",
  },
];

export default function Onboarding({ onDone }) {
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;
  const s = STEPS[step];
  const finish = () => {
    try { localStorage.setItem("mz_onboarded", "1"); } catch {}
    onDone();
  };
  const next = () => {
    if (last) { finish(); }
    else setStep((i) => i + 1);
  };
  const begin = () => {
    store.restart();
    finish();
  };
  return (
    <div className="onboard-backdrop">
      <div className="onboard">
        <div className="onboard-close" onClick={finish} title="跳过引导"><Icon.collapse /></div>
        <div className="onboard-icon" style={{ background: step === 0 ? "linear-gradient(145deg,#4c8dff,#2b5fd4)" : step === 4 ? "linear-gradient(145deg,#c08bff,#8455e8)" : "linear-gradient(145deg,#34c9a1,#1f9a78)" }}>
          <IconGlyph name={s.icon} />
        </div>
        <div className="onboard-title">{s.title}</div>
        <div className="onboard-body">{s.body}</div>
        <div className="onboard-dots">
          {STEPS.map((_, i) => <i key={i} className={i === step ? "on" : ""} />)}
        </div>
        <div className="onboard-actions">
          <button className="tb" onClick={finish}>跳过</button>
          {last ? (
            <button className="send-btn" onClick={begin}>开始使用 <Icon.send style={{ width: 14, height: 14 }} /></button>
          ) : (
            <button className="send-btn" onClick={next}>下一步 <Icon.send style={{ width: 14, height: 14 }} /></button>
          )}
          <button className="tb" onClick={() => setStep((i) => Math.max(0, i - 1))} disabled={step === 0}>上一步</button>
        </div>
      </div>
    </div>
  );
}

function IconGlyph({ name }) {
  const map = { sparkle: <Icon.sparkle />, workbench: <Icon.workbench />, folder: <Icon.folder />, document: <Icon.document />, code: <Icon.code />, activity: <Icon.activity /> };
  return map[name] || <Icon.sparkle />;
}
