import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { attachmentDir } from "../todo.js";

export function expandHome(path) {
  if (path === "~") return homedir();
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}

export function resolveDataHome() {
  const override = process.env.DOCKET_HOME || process.env.HERDR_TODO_HOME;
  if (override) return resolve(expandHome(override));
  const config = join(homedir(), ".config");
  const current = join(config, "docket");
  const legacy = join(config, "herdr-todo");
  if (!existsSync(current) && statSync(legacy, { throwIfNoEntry: false })?.isDirectory()) return legacy;
  return current;
}

export function resolveAttachmentDir(dataHome) {
  const herdr = process.env.HERDR_APP_HOME || join(homedir(), ".config/herdr-app");
  return process.env.HERDR_APP_HOME || statSync(herdr, { throwIfNoEntry: false })?.isDirectory()
    ? join(herdr, attachmentDir) : join(dataHome, "attachments");
}

if (import.meta.main) console.log(resolveDataHome());
