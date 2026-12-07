import { readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { ui } from "../i18n.js";
import { cutItem, parseFile, projectFile } from "../todo.js";
import manifest from "../mod.json";
import { resolveDataHome } from "./data-home.js";
import { findItem, language, listFiles, loadConfig, readJson } from "./actions.js";
export { findItem, listFiles, loadItems } from "./actions.js";

const dataHome = resolveDataHome();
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
  return loadConfig(dataHome, { create: true });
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
