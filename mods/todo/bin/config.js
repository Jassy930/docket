import { mkdirSync, readFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join, resolve } from "node:path";

function expandHome(path) {
  if (path === "~") return homedir();
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw new Error(`读取 ${path} 失败：${err.message}`);
  }
}

const dataHome = resolve(expandHome(process.env.HERDR_TODO_HOME || "~/.config/herdr-todo"));
export const cacheFile = join(dataHome, "agents.json");
export const localMachine = hostname();
const configFile = join(dataHome, "config.json");

export function readConfig() {
  const saved = readJson(configFile);
  const todoFile = resolve(dataHome, expandHome(saved?.todoFile ?? "todo.md"));
  const agents = {};
  const defaults = { claude: { app: "claude-code" }, antigravity: { taskArg: ["-i"] } };
  for (const key of new Set([...Object.keys(defaults), ...Object.keys(saved?.agents ?? {})])) {
    agents[key] = { app: key, extraArgs: [], taskArg: null, ...defaults[key], ...saved?.agents?.[key] };
  }

  return {
    version: saved?.version ?? 1,
    lang: saved?.lang ?? "zh",
    todoFile,
    hubSpace: saved?.hubSpace ?? "todo-hub",
    agents,
    policy: { defaultAgent: "claude", leaderAgent: "claude", liaisonAgent: null, limits: {}, guide: "", ...saved?.policy },
    configured: saved !== null,
  };
}

export function readAgentCache() {
  const cache = readJson(cacheFile);
  if (!cache) throw new Error("缺少 agents.json。请打开一次面板以刷新 agent 列表。可用的 key：无");
  return cache;
}

if (import.meta.main) {
  const config = readConfig();
  mkdirSync(dataHome, { recursive: true });
  console.log(JSON.stringify({ config, localMachine, cacheFile, todoDir: dirname(config.todoFile) }));
}
