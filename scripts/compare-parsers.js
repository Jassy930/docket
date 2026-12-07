import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parse } from "../mods/docket/todo.js";
import { protocol } from "../mods/docket/i18n.js";

const directory = process.argv[2];
if (!directory) throw Error("Usage: bun scripts/compare-parsers.js <legacy-repository>");
const root = resolve(directory);
const legacy = await import(pathToFileURL(join(root, "mod/todo.js")).href);
const archives = readdirSync(join(root, "archive")).filter((name) => name.endsWith(".md")).sort();
const files = ["todo.md", ...archives.map((name) => join("archive", name))];
// Check plain prose too: a mention in a detail line need not change a parsed item.
const en = protocol.en;
const markers = [
  ...Object.values(en.tags).filter((word) => word !== en.tags.hub).map((word) => "#" + word),
  ...Object.values(en.kinds),
  ...Object.values(en.events),
];
const mentions = new Map(markers.map((word) => [word, 0]));
let count = 0;
for (const file of files) {
  const source = readFileSync(join(root, file), "utf8");
  for (const line of source.split("\n")) {
    for (const marker of markers) {
      if (line.includes(marker)) mentions.set(marker, mentions.get(marker) + 1);
    }
  }
  // This compares protocol fields on legacy data. Project placement and per-file
  // occurrence numbers depend on the split, which this read-only check does not perform.
  const stripProject = (line) => line.replace(/\s+space:\S+/g, "");
  const normalized = source.split("\n").map((line) =>
    /^\s*- \[[ xX]\] /.test(line) ? stripProject(line) : line).join("\n");
  const before = legacy.parse(source).map(({ space, group, nth, ...item }) =>
    ({ attachments: [], ...item, line: stripProject(item.line) }));
  const after = parse(normalized).map(({ group, nth, ...item }) => item);
  if (before.length !== after.length) throw Error(`${file}: item count differs (${before.length} vs ${after.length})`);
  before.forEach((item, i) => {
    if (isDeepStrictEqual(item, after[i])) return;
    const keys = new Set([...Object.keys(item), ...Object.keys(after[i])]);
    const fields = [...keys].filter((key) => !isDeepStrictEqual(item[key], after[i][key]));
    throw Error(`${file}: item ${i + 1} differs in ${fields.join(", ")}`);
  });
  count += before.length;
  console.log(`${file}: ${before.length} items matched`);
}
for (const [marker, lines] of mentions) console.log(`${marker.trimEnd()}: ${lines} matching lines`);
console.log(`${files.length} files, ${count} items, 0 differences`);
