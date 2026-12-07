import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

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

if (import.meta.main) console.log(resolveDataHome());
