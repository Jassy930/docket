import { mkdirSync, readFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ui } from "../i18n.js";
import manifest from "../mod.json";

const language = (value) => (value ?? process.env.LANG ?? "").startsWith("zh") ? "zh" : "en";

function expandHome(path) {
  if (path === "~") return homedir();
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}

function readJson(path, lang = language()) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw new Error(ui[lang].configRead(path, err.message));
  }
}

const dataHome = resolve(expandHome(process.env.HERDR_TODO_HOME || "~/.config/herdr-todo"));
export const cacheFile = join(dataHome, "agents.json");
export const localMachine = hostname();
export const configFile = join(dataHome, "config.json");
export const skillDir = join(dataHome, "skill");

export const leaderGuide = join(skillDir, "roles/leader.md");
export const liaisonGuide = join(skillDir, "roles/liaison.md");

export function skillStatus() {
  let renderedVersion = null;
  try {
    const skill = readFileSync(join(skillDir, "SKILL.md"), "utf8");
    renderedVersion = /^  version: "([^"\n]+)"$/m.exec(skill)?.[1] ?? null;
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  return { modVersion: manifest.version, renderedVersion, matches: renderedVersion === manifest.version };
}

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
    lang: language(saved?.lang),
    todoFile,
    hubSpace: saved?.hubSpace ?? "todo-hub",
    agents,
    policy: { defaultAgent: "claude", leaderAgent: "claude", liaisonAgent: null, limits: {}, guide: "", notesFile: null, autoCleanup: true, ...saved?.policy },
    configured: saved !== null,
  };
}

export function readAgentCache(lang = language()) {
  const cache = readJson(cacheFile, lang);
  if (!cache) throw new Error(ui[lang].cacheMissing);
  return cache;
}

if (import.meta.main) {
  const config = readConfig();
  mkdirSync(dataHome, { recursive: true });
  console.log(JSON.stringify({ config, localMachine, cacheFile, leaderGuide, todoDir: dirname(config.todoFile), skill: skillStatus() }));
}
