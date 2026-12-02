#!/usr/bin/env bun
// 每个项目独立归档，仍被其他项目依赖的事项留在原处。
// 没有 done: 日期的已完成事项先补记今天。面板启动和每天跨零点时自动跑，也可以手动跑：
//
//   bun bin/archive.js [--days N]
import { ui } from "../i18n.js";
import { join } from "node:path";
import { readConfig, listFiles } from "./config.js";
import { archive, neededIds, parseFile, ymd } from "../todo.js";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";

const config = readConfig();
const i = process.argv.indexOf("--days");
const days = i < 0 ? 3 : Number(process.argv[i + 1]);
const today = ymd(new Date());

const files = listFiles(config).map((file) => {
  const path = join(config.todoDir, file);
  return { file, path, text: readFileSync(path, "utf8") };
});
const needed = neededIds(files.flatMap(({ file, text }) => parseFile(file, text)));
for (const { file, path, text } of files) {
  const r = archive(text, today, days, needed);
  if (r.text === text) continue;
  if (!existsSync(path) || readFileSync(path, "utf8") !== text) {
    console.error("archive: " + file + " 刚被改过，这次跳过");
    continue;
  }
  // 先追加月档，源文件最后改；中断时保留原事项。
  const dir = join(config.todoDir, "archive", file.slice(0, -3));
  for (const [month, block] of Object.entries(r.moved)) {
    mkdirSync(dir, { recursive: true });
    const dest = join(dir, month + ".md");
    appendFileSync(dest, (existsSync(dest) ? "" : "# " + ui[config.lang].archive + " " + month + "\n\n") + block);
  }
  writeFileSync(path, r.text);
  const archived = Object.values(r.moved).join("").split("\n").filter((line) => /^- \[[xX]\] /.test(line)).length;
  console.log(JSON.stringify({ file, archived, months: Object.keys(r.moved) }));
}
