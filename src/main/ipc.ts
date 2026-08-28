import { ipcMain } from "electron";
import { CH_COMMAND } from "../shared/ipc.js";
import type { RendererCommand } from "../shared/events.js";

export function registerIPC(harness: { handleCommand(cmd: RendererCommand): Promise<unknown> }) {
  ipcMain.handle(CH_COMMAND, (_e, cmd: RendererCommand) => harness.handleCommand(cmd));
  ipcMain.on(CH_COMMAND, (_e, cmd: RendererCommand) => void harness.handleCommand(cmd));
}
