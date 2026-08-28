import { spawn } from "node:child_process";

// 1. 编 main + preload
await import("./build-main.mjs");

// 2. 起 vite dev server
const vite = spawn("npx", ["vite", "--port", "5177", "--strictPort"], {
  stdio: "inherit",
  shell: true,
});

await new Promise((r) => setTimeout(r, 1600));

// 3. 起 electron，指向 dev server
const env = { ...process.env, VITE_DEV_SERVER_URL: "http://localhost:5177", OPENMIZAR_DEV: "1" };
const electron = spawn("npx", ["electron", "."], { stdio: "inherit", shell: true, env });

const kill = () => {
  electron.kill("SIGTERM");
  vite.kill("SIGTERM");
  process.exit(0);
};
process.on("SIGINT", kill);
process.on("SIGTERM", kill);
