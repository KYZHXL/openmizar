import type { AgentContext, AgentSpec, ModelAdapter, Tool } from "../shared/contracts.js";

/**
 * 共享的「单智能体任务执行」—— 真实机制，模型可换。
 *  - 记忆检索并入 system prompt；工具执行/任务完成写记忆
 *  - 捕获最近一次 tool-fs 写入作为真实交付 payload
 */
export async function runAgentTask(agent: AgentSpec, ctx: AgentContext): Promise<void> {
  const model = ctx.resolve("model", agent.model) as unknown as ModelAdapter;
  if (!model?.streamChat) return;

  const tools = [...(agent.tools || []), ...(ctx.mcpTools || []), ...(ctx.dynamicTools || [])]
    .map((id) => ctx.resolve("tool", id) as unknown as Tool)
    .filter(Boolean)
    .map((t) => t.spec());

  // 记忆检索
  let system = `你是 ${agent.role}，负责：${ctx.mission.goal}。你的职责是产出一个可直接打开的真实成果文件。
务必调用 tool-office 或 tool-fs，把成果写成真实文件（.docx / .xlsx / .md 等）落到用户工作区，并让成果内容进入该文件。
不要只给出文字回答——要落地成一份可交付的文件。请按需调用工具并产出真实内容。`;
  try {
    const recalls = ctx.memory ? await ctx.memory.search(ctx.mission.goal, { limit: 4 }) : [];
    if (recalls.length) system += `\n[相关记忆]\n${recalls.map((r) => `· ${r.key}: ${JSON.stringify(r.value)}`).join("\n")}`;
  } catch {}

  const messages = [{ role: "system", content: system }, { role: "user", content: ctx.mission.goal }];

  ctx.emit({ type: "AgentStatus", agentId: agent.id, status: "running", progress: 6, currentAction: "执行任务并调用工具" });
  ctx.emit({ type: "SubtaskState", agentId: agent.id, label: "拆解与计划", state: "done" });
  ctx.emit({ type: "SubtaskState", agentId: agent.id, label: "调用工具", state: "doing" });

  let lastArtifact: { path: string; content: string; kind?: string; ext?: string } | null = null;
  let wholeText = "";

  for (let turn = 0; turn < 6; turn++) {
    const toolCalls: { id: string; name: string; args: Record<string, unknown> }[] = [];
    let finalText = "";
    for await (const evt of model.streamChat(
      { model: agent.model, messages, tools },
      { config: () => ({}), log: (_a, _s, t) => ctx.emit({ type: "Log", agentId: agent.id, stream: "stdout", text: t }) }
    )) {
      if (evt.type === "token") ctx.emit({ type: "AgentToken", agentId: agent.id, delta: evt.delta });
      else if (evt.type === "tool_call") toolCalls.push(evt.call);
      else if (evt.type === "done") finalText = evt.text || finalText;
      else if (evt.type === "error") ctx.emit({ type: "Log", agentId: agent.id, stream: "stderr", text: `模型错误: ${evt.message}` });
    }

    wholeText += (wholeText ? "\n\n" : "") + finalText;

    if (!toolCalls.length) {
      // 无工具调用 = 任务完成（把最后文本也并入记忆）
      if (finalText && ctx.memory) {
        const key = `agent:${agent.id}:${Date.now()}`;
        ctx.emit({ type: "MemoryWrite", agentId: agent.id, key });
        void ctx.memory.write({ key, value: { role: agent.role, text: finalText }, agentId: agent.id, ts: Date.now() });
      }
      break;
    }

    messages.push({ role: "assistant", content: finalText, toolCalls });
    for (const call of toolCalls) {
      // 工具名支持短名（API 侧）与 manifest id 两种
      let tool = ctx.resolve("tool", call.name) as unknown as Tool;
      if (!tool && !call.name.startsWith("@")) tool = ctx.resolve("tool", "@openmizar/" + call.name) as unknown as Tool;
      ctx.emit({ type: "AgentToolCall", agentId: agent.id, callId: call.id, toolName: call.name, args: call.args, state: "run" });
      const t0 = Date.now();
      let res: any;
      try {
        res = tool ? await tool.run(call.args, ctx.toolContext(agent.id)) : { ok: false, error: "tool not found" };
      } catch (err) {
        res = { ok: false, error: String(err) };
      }
      ctx.emit({
        type: "ToolExecuted",
        agentId: agent.id,
        callId: call.id,
        ok: !!res.ok,
        durationMs: Date.now() - t0,
        result: res.data,
      });
      // 捕获真实文件产出（fs 文本 / office 办公件）
      if ((call.name === "@openmizar/tool-fs" || call.name === "tool-fs") && String(call.args?.op) === "write" && res?.ok && res.data) {
        lastArtifact = { path: res.data.path, content: res.data.content || "", kind: "file" };
      }
      if ((call.name === "@openmizar/tool-office" || call.name === "tool-office") && String(call.args?.op) === "create" && res?.ok && res.data) {
        lastArtifact = { path: res.data.path, content: res.data.preview || "", kind: "office", ext: res.data.ext };
      }
      messages.push({ role: "tool", content: JSON.stringify(res.data ?? { ok: res.ok }), toolCallId: call.id });
    }
  }

  // 兜底：模型若只回了文字而未写文件，把成果落地为真实文件（保证交付非空）
  if (!lastArtifact && wholeText.trim()) {
    const office = ctx.resolve("tool", "@openmizar/tool-office") as unknown as Tool;
    try {
      const callId = "fallback-" + Date.now();
      ctx.emit({ type: "AgentToolCall", agentId: agent.id, callId, toolName: "@openmizar/tool-office", args: { op: "create", kind: "docx" }, state: "run" });
      const t0 = Date.now();
      const res = await office.run({ op: "create", kind: "docx", path: `${agent.name}-deliverable.docx`, content: wholeText.trim() }, ctx.toolContext(agent.id));
      ctx.emit({ type: "ToolExecuted", agentId: agent.id, callId, ok: !!res?.ok, durationMs: Date.now() - t0, result: res?.data });
      if (res?.ok && res.data) lastArtifact = { path: res.data.path, content: res.data.preview || wholeText, kind: "office", ext: "docx" };
    } catch {}
    if (!lastArtifact) {
      const fs = ctx.resolve("tool", "@openmizar/tool-fs") as unknown as Tool;
      try {
        const callId = "fallback-" + Date.now();
        ctx.emit({ type: "AgentToolCall", agentId: agent.id, callId, toolName: "@openmizar/tool-fs", args: { op: "write", path: `${agent.name}-deliverable.md` }, state: "run" });
        const t0 = Date.now();
        const res = await fs.run({ op: "write", path: `${agent.name}-deliverable.md`, content: wholeText.trim() }, ctx.toolContext(agent.id));
        ctx.emit({ type: "ToolExecuted", agentId: agent.id, callId, ok: !!res?.ok, durationMs: Date.now() - t0, result: res?.data });
        if (res?.ok && res.data) lastArtifact = { path: res.data.path, content: wholeText.trim(), kind: "file" };
      } catch {}
    }
    if (lastArtifact) ctx.emit({ type: "Log", agentId: agent.id, stream: "stdout", text: `已把成果落盘为 ${lastArtifact.path}` });
  }

  // 交付（真实 payload 优先）
  const artifactType = agent.deliverableType || ctx.mission.deliverable?.type || "hero";
  ctx.emit({ type: "SubtaskState", agentId: agent.id, label: "调用工具", state: "done" });
  ctx.emit({ type: "SubtaskState", agentId: agent.id, label: "产出成品", state: "done" });
  const title = `${agent.role} 成品`;
  const sub = `${artifactType} · ${agent.name} 交付`;
  ctx.emit({
    type: "DeliverableUpdated",
    agentId: agent.id,
    artifactType,
    title,
    sub,
    progress: 100,
    payload: lastArtifact ? { kind: lastArtifact.kind || "file", path: lastArtifact.path, content: lastArtifact.content } : undefined,
  });
  ctx.emit({ type: "AgentStatus", agentId: agent.id, status: "done", progress: 100, currentAction: "已完成 · 交付" });
  ctx.emit({ type: "AgentCompleted", agentId: agent.id, artifactType, artifact: { title, sub } });
}
