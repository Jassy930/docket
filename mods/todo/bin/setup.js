#!/usr/bin/env bun
import { existsSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { protocol, promptLine, ui } from "../i18n.js";
import manifest from "../mod.json";
import { cacheFile, configFile, listFiles, localMachine, readAgentCache, readConfig, skillDir, skillStatus } from "./config.js";

function render(config) {
  const { lang } = config;
  const { notesFile } = config.policy;
  if (notesFile != null && (typeof notesFile !== "string" || !isAbsolute(notesFile))) {
    throw Error(ui[lang].notesFileAbsolute);
  }
  const notes = notesFile ? `\n${ui[lang].readNotes(notesFile)}\n` : "";
  const { tags, events } = protocol[lang];
  const values = {
    BIN: import.meta.dir.replaceAll("'", "'\\''"),
    TODO_DIR: config.todoDir, CONFIG: configFile, SKILL_DIR: skillDir, HUB_SPACE: config.hubSpace,
    VERSION: manifest.version,
    ...Object.fromEntries(Object.entries(tags).map(([k, v]) => [`TAG_${k}`, "#" + v])),
    ...Object.fromEntries(Object.entries(events).map(([k, v]) => [`EVENT_${k}`, v])),
    DECISION_LINE: promptLine(lang, "decision", "YYYY-MM-DD", "…", "user"),
    FEEDBACK_LINE: promptLine(lang, "feedback", "YYYY-MM-DD", "…"),
    COMMENT_LINE: promptLine(lang, "comment", "YYYY-MM-DD", "…", "pending"),
    RESOLVED_LINE: promptLine(lang, "comment", "YYYY-MM-DD", "…", "resolved"),
    REPLY_LINE: promptLine(lang, "reply", "YYYY-MM-DD", "…", "leader"),
  };
  const mod = dirname(import.meta.dir);
  const files = ["leader", "liaison", "hub"].map((role) =>
    [join(mod, "roles", lang, role + ".md"), join(skillDir, "roles", role + ".md")]);
  files.push([join(mod, "skill", lang, "SKILL.md"), join(skillDir, "SKILL.md")]);
  for (const [template, dest] of files) {
    const result = readFileSync(template, "utf8").replace(/\{\{([\w]+)\}\}/g, (_, key) => {
      if (!Object.hasOwn(values, key)) throw Error(`Unknown placeholder ${key} in ${template}`);
      return values[key];
    }) + notes;
    if (existsSync(dest) && readFileSync(dest, "utf8") === result) continue;
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, result);
  }
  console.log(`${skillDir} (${lang}, ${manifest.version})`);
}

function linkSkill(directory) {
  if (!existsSync(join(skillDir, "SKILL.md"))) throw Error("Run render-skill first.");
  const parent = resolve(directory);
  const dest = join(parent, "herdr-todo");
  mkdirSync(parent, { recursive: true });
  try {
    symlinkSync(skillDir, dest, "dir");
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    if (!isSkillLink(dest)) throw Error(`Conflict: ${dest} already exists. Left it in place.`);
  }
  console.log(`${dest} -> ${skillDir}`);
}

function isSkillLink(path) {
  try { return resolve(dirname(path), readlinkSync(path)) === skillDir; }
  catch (err) { if (err.code === "EINVAL") return false; throw err; }
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === "render-skill" && !args.length) {
    render(readConfig());
  } else if (cmd === "link-skill" && args.length === 1 && args[0]) {
    linkSkill(args[0]);
  } else if (cmd === "status" && !args.length) {
    const config = readConfig();
    const agentCache = existsSync(cacheFile) ? readAgentCache(config.lang) : null;
    console.log(JSON.stringify({ configFile, config, fileCount: listFiles(config).length, localMachine, cacheFile, agentCache, skillDir, skill: skillStatus() }, null, 2));
  } else throw Error("Usage: bun bin/setup.js render-skill | link-skill <directory> | status");
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
