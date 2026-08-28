import type { PluginRegistry } from "./plugin-registry.js";

import { factory as modelSim } from "../plugins/model-sim/index.js";
import { factory as modelDs } from "../plugins/model-ds/index.js";
import { factory as modelAnthropic } from "../plugins/model-anthropic/index.js";
import { factory as toolAgentDesigner } from "../plugins/tool-agent-designer/index.js";
import { factory as toolShell } from "../plugins/tool-shell/index.js";
import { factory as toolWrite } from "../plugins/tool-write/index.js";
import { factory as toolRead } from "../plugins/tool-read/index.js";
import { factory as toolFs } from "../plugins/tool-fs/index.js";
import { factory as toolKnowledge } from "../plugins/tool-knowledge/index.js";
import { factory as toolOffice } from "../plugins/tool-office/index.js";
import { factory as toolOcr } from "../plugins/tool-ocr/index.js";
import { factory as toolSkill } from "../plugins/tool-skill/index.js";
import { factory as toolPluginSdk } from "../plugins/tool-plugin-sdk/index.js";
import { factory as agentPlanner } from "../plugins/agent-planner/index.js";
import { factory as agentSingle } from "../plugins/agent-single/index.js";
import { factory as agentMulti } from "../plugins/agent-multi/index.js";
import { factory as memoryJson } from "../plugins/memory-json/index.js";

export function registerPlugins(registry: PluginRegistry) {
  for (const f of [
    modelSim,
    modelDs,
    modelAnthropic,
    toolAgentDesigner,
    toolShell,
    toolWrite,
    toolRead,
    toolFs,
    toolKnowledge,
    toolOffice,
    toolOcr,
    toolSkill,
    toolPluginSdk,
    agentPlanner,
    agentSingle,
    agentMulti,
    memoryJson,
  ]) {
    registry.register(f);
  }
}
