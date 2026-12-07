#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { findItem, loadItems, readConfig } from "./config.js";
import { attachImage } from "./attachments.js";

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
  const path = await attachImage(config, selected, file, caption, process.env.HC_TERMINAL_ID || "cli");
  console.log(JSON.stringify({ file: selected.file, nth, path }));
} catch (err) {
  console.error("attach: " + err.message);
  process.exitCode = 1;
}
