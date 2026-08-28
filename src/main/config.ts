import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface AppConfig {
  userData: string;
  model: Record<string, Record<string, unknown>>;
}

const DEFAULTS: Pick<AppConfig, "model"> = {
  model: {
    default: "@openmizar/model-sim",
    "@openmizar/model-ds": { apiKey: "", baseURL: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    "@openmizar/model-anthropic": { apiKey: "", baseURL: "https://api.anthropic.com", model: "claude-sonnet-4-20250514" },
  },
};

export async function loadConfig(userData: string): Promise<AppConfig> {
  const file = join(userData, "config.json");
  let disk: Partial<AppConfig> = {};
  try {
    disk = JSON.parse(await readFile(file, "utf8"));
  } catch {
    // 首次运行
  }
  const config: AppConfig = { userData, model: { ...DEFAULTS.model, ...(disk.model ?? {}) } };
  // 有真模型 key（配置或环境变量）且用户未显式指定时，自动缺省到真模型
  const ds = config.model["@openmizar/model-ds"] as { apiKey?: string } | undefined;
  const hasKey = ds?.apiKey || process.env.OPENMIZAR_DS_API_KEY;
  if (hasKey && !(disk.model as Record<string, unknown> | undefined)?.default) {
    config.model.default = "@openmizar/model-ds";
  }
  // 环境变量可强制指定模型（例如测试时强制 sim）
  if (process.env.OPENMIZAR_MODEL) config.model.default = process.env.OPENMIZAR_MODEL;
  return config;
}

export async function saveConfig(userData: string, config: AppConfig): Promise<void> {
  const file = join(userData, "config.json");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(config, null, 2));
}
