import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join, resolve } from "node:path";
import { ui } from "../i18n.js";
import { cutItem, parseFile, projectFile } from "../todo.js";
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
  const lang = language(saved?.lang);
  if (saved && Object.hasOwn(saved, "todoFile")) throw Error(ui[lang].todoFileRemoved);
  const todoDir = resolve(dataHome, expandHome(saved?.todoDir ?? "todo"));
  mkdirSync(todoDir, { recursive: true });
  const agents = {};
  const defaults = { claude: { app: "claude-code" }, antigravity: { taskArg: ["-i"] } };
  for (const key of new Set([...Object.keys(defaults), ...Object.keys(saved?.agents ?? {})])) {
    agents[key] = { app: key, extraArgs: [], taskArg: null, ...defaults[key], ...saved?.agents?.[key] };
  }

  return {
    version: saved?.version ?? 1,
    lang,
    todoDir,
    hubSpace: saved?.hubSpace ?? "todo-hub",
    agents,
    policy: { defaultAgent: "claude", leaderAgent: "claude", liaisonAgent: null, limits: {}, guide: "", notesFile: null, autoCleanup: true, ...saved?.policy },
    configured: saved !== null,
  };
}

export function listFiles({ todoDir }) {
  return readdirSync(todoDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name).sort();
}

export function loadItems(config) {
  return listFiles(config).flatMap((file) => parseFile(file, readFileSync(join(config.todoDir, file), "utf8")));
}

export function findItem(items, line, nth = 0, space, lang = language()) {
  const sameLine = items.filter((it) => it.line === line);
  const matches = sameLine.filter((it) => it.nth === nth && (!space || it.file === projectFile(space)));
  if (matches.length === 1) return matches[0];
  const projects = (rows) => [...new Set(rows.map((it) => it.file.slice(0, -3)))].join(", ");
  if (matches.length > 1) throw Error(ui[lang].ambiguousLine(projects(matches)));
  throw Error(ui[lang].lineMissing + (sameLine.length ? " (" + projects(sameLine) + ", --nth)" : ""));
}

export function listLocator(items, it) {
  const duplicate = items.some((x) => x.file !== it.file && x.line === it.line && x.nth === it.nth);
  return it.line + (it.nth ? "　--nth " + it.nth : "") + (duplicate ? "　--space " + Bun.$.escape(it.file.slice(0, -3)) : "");
}

function readOptional(path) {
  try { return readFileSync(path, "utf8"); }
  catch (err) { if (err.code === "ENOENT") return null; throw err; }
}

export function moveItem(config, it, toSpace, { withParent = false } = {}) {
  const words = ui[config.lang];
  if (it.indent !== 0 && !withParent) throw Error(words.moveTopOnly);
  const file = projectFile(toSpace);
  if (file === it.file) return it;
  const source = join(config.todoDir, it.file);
  const dest = join(config.todoDir, file);
  const original = readFileSync(source, "utf8");
  const cut = cutItem(original, it.line, it.nth, withParent);
  if (!cut) throw Error(withParent ? words.blockMissing : words.lineMissing);
  const before = readOptional(dest);
  const nth = parseFile(file, before).filter((x) => x.line === it.line).length + cut.nthInBlock;
  const next = (before ?? "") + (before && !before.endsWith("\n") ? "\n" : "") + cut.block + "\n";
  if (readOptional(dest) !== before) throw Error(file + " — " + words.fileBusy);
  writeFileSync(dest, next, { flag: before === null ? "wx" : "w" });
  try {
    if (readFileSync(source, "utf8") !== original) throw Error(words.fileBusy);
    writeFileSync(source, cut.rest);
  } catch (err) {
    throw Error(words.moveCopied(file, it.file, err.message));
  }
  return findItem(parseFile(file, next), it.line, nth, toSpace, config.lang);
}

export function readAgentCache(lang = language()) {
  const cache = readJson(cacheFile, lang);
  if (!cache) throw new Error(ui[lang].cacheMissing);
  return cache;
}

if (import.meta.main) {
  const config = readConfig();
  console.log(JSON.stringify({ config, localMachine, cacheFile, leaderGuide, files: listFiles(config), skill: skillStatus() }));
}
