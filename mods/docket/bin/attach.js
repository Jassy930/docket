#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";
import { parseArgs } from "node:util";
import { attachmentDir, ymd } from "../todo.js";
import { findItem, loadItems, readConfig } from "./config.js";
import { writeItem } from "./actions.js";

const limit = 10 * 1024 * 1024;

function matchesType(bytes, ext) {
  switch (ext) {
    case "png": return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "jpg": return bytes.subarray(0, 3).toString("hex") === "ffd8ff";
    case "gif": return ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6));
    case "webp": return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    case "svg": return /^\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE\s+svg\b[^>]*>\s*)*<svg(?=[\s/>])/.test(bytes.toString("utf8"));
    default: return false;
  }
}

function storeImage(file) {
  const ext = extname(file).slice(1).toLowerCase().replace(/^jpeg$/, "jpg");
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > limit) throw Error("Expected an image file of at most 10 MiB.");
  const bytes = readFileSync(file);
  if (bytes.length > limit || !matchesType(bytes, ext)) throw Error("Expected a PNG, JPEG, GIF, WebP or SVG matching its extension (max 10 MiB).");
  const name = createHash("sha256").update(bytes).digest("hex") + "." + ext;
  const dir = join(process.env.HERDR_APP_HOME || join(homedir(), ".config/herdr-app"), attachmentDir);
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, name);
  if (!existsSync(dest)) {
    // Publish only complete bytes: another item may already reference the same image.
    const tmp = dest + "." + process.pid + ".tmp";
    try {
      writeFileSync(tmp, bytes);
      renameSync(tmp, dest);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  return name;
}

try {
  const [line, ...args] = process.argv.slice(2);
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    space: { type: "string" }, nth: { type: "string", default: "0" },
  } });
  const nth = Number(values.nth);
  const [file, caption] = positionals;
  if (!line || !values.space?.trim() || !/^\d+$/.test(values.nth) || !Number.isSafeInteger(nth) || !file || positionals.length > 2)
    throw Error('Usage: attach.js "<current full item line>" --space <project> [--nth N] <image> ["caption"]');
  const config = readConfig();
  const selected = findItem(loadItems(config), line, nth, values.space, config.lang);
  const path = storeImage(file);
  const note = { path, source: process.env.HC_TERMINAL_ID || "cli",
    caption: (caption?.trim() || basename(file)).replace(/[\r\n]+/g, " ") };
  await writeItem(config, selected, "attach", note, ymd(new Date()));
  console.log(JSON.stringify({ file: selected.file, nth, path }));
} catch (err) {
  console.error("attach: " + err.message);
  process.exitCode = 1;
}
