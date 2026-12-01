#!/usr/bin/env bun
// 把 todo.md 里完成超过 3 天的顶层事项（连同子事项、详情、prompt）移到 archive/<年-月>.md。
// 没有 done: 日期的已完成事项先补记今天。面板启动和每天跨零点时自动跑，也可以手动跑：
//
//   bun bin/archive.js [--days N]
import { ui } from "../i18n.js";
import { dirname, join } from "node:path";
import { readConfig } from "./config.js";
import { archive, ymd } from "../todo.js";
import { appendFileSync, existsSync, mkdirSync } from "fs";

const { todoFile: TODO, lang } = readConfig();
const DIR = join(dirname(TODO), "archive");
const i = process.argv.indexOf("--days");
const days = i < 0 ? 3 : Number(process.argv[i + 1]);
const today = ymd(new Date());

const text = await Bun.file(TODO).text();
const r = archive(text, today, days);
if (r.text === text) process.exit(0);

// 写之前再读一次：被面板或 agent 改过就放弃这次，下次再归档（不会丢，也不会重复）。
if ((await Bun.file(TODO).text()) !== text) { console.error("archive: todo.md 刚被改过，这次跳过"); process.exit(0); }
// 先追加到归档，再改 todo.md：最坏情况是归档里多一份，不会丢事项。
mkdirSync(DIR, { recursive: true });
for (const [month, block] of Object.entries(r.moved)) {
  const file = join(DIR, `${month}.md`);
  appendFileSync(file, (existsSync(file) ? "" : `# ${ui[lang].archive} ${month}\n\n`) + block);
}
await Bun.write(TODO, r.text);
const n = Object.values(r.moved).join("").split("\n").filter((l) => /^- \[[xX]\] /.test(l)).length;
console.log(JSON.stringify({ archived: n, months: Object.keys(r.moved) }));
