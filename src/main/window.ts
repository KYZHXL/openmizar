import { BrowserWindow } from "electron";
import { join } from "node:path";

export function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: "#f5f7fb",
    title: "OpenMizar · Agent 工作台",
    autoHideMenuBar: true,
    icon: join(__dirname, "..", "dist", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      preload: join(__dirname, "preload.cjs"),
    },
  });
  win.setTitle("OpenMizar · Agent 工作台");
  return win;
}
