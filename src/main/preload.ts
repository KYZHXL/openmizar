import { contextBridge, ipcRenderer } from "electron";
import { CH_COMMAND, CH_EVENT } from "../shared/ipc.js";
import type { HarnessEvent, RendererCommand } from "../shared/events.js";

// 类型化 IPC 桥：renderer 只经 window.openmizar 与 harness 通信，绝不碰 Node。
const api = {
  send: (cmd: RendererCommand) => ipcRenderer.send(CH_COMMAND, cmd),
  invoke: <R = unknown>(cmd: RendererCommand): Promise<R> => ipcRenderer.invoke(CH_COMMAND, cmd),
  skipOnboard: process.env.OPENMIZAR_SKIP_ONBOARD === "1",
  onEvent: (fn: (e: HarnessEvent) => void) => {
    const l = (_: unknown, p: HarnessEvent) => fn(p);
    ipcRenderer.on(CH_EVENT, l);
    return () => ipcRenderer.removeListener(CH_EVENT, l);
  },
};

contextBridge.exposeInMainWorld("openmizar", api);
