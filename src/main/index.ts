import { app, BrowserWindow } from "electron";
import path from "node:path";
import { loadConfig, saveConfig } from "./config.js";
import { EventBus } from "./harness/event-bus.js";
import { PluginRegistry } from "./harness/plugin-registry.js";
import { registerPlugins } from "./harness/generated.registry.js";
import { Orchestrator } from "./harness/orchestrator.js";
import { registerIPC } from "./ipc.js";
import { createWindow } from "./window.js";
import { CH_EVENT } from "../shared/ipc.js";

// CJS 输出下由 Node 提供 __dirname（指向 out/）
declare const __dirname: string;

let win: BrowserWindow | null = null;

app.whenReady().then(async () => {
  const userData = process.env.OPENMIZAR_USER_DATA || app.getPath("userData");
  const config = await loadConfig(userData);

  const bus = new EventBus();
  const registry = new PluginRegistry();
  registerPlugins(registry);
  const orchestrator = new Orchestrator({
    registry,
    bus,
    config,
    persist: async (cfg) => {
      await saveConfig(userData, cfg as never);
    },
  });

  win = createWindow();
  bus.setSink((e) => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send(CH_EVENT, e);
  });

  registerIPC(orchestrator);
  await orchestrator.boot();

  const devURL = process.env.VITE_DEV_SERVER_URL;
  if (devURL) {
    await win.loadURL(devURL);
  } else {
    // __dirname = out/；dist 与 out 同级（dev：项目/dist；asar 内：app.asar/dist）
    await win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  win.on("closed", () => {
    win = null;
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
