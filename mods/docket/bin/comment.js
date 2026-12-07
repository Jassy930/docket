#!/usr/bin/env bun
//   bun bin/comment.js list [--space <space>]                          还没处理的评论（leader 巡检时查漏）
//   bun bin/comment.js done "<事项整行原文>" [--nth N] "<一句话回复>"    把这条事项的待处理评论标为已处理，并写上回复
import { join } from "node:path";
import { ui } from "../i18n.js";
import { readConfig, findItem, listLocator, loadItems } from "./config.js";
import { parse, resolveComments, ymd, projectFile } from "../todo.js";

const config = readConfig();
const { lang } = config;
function die(msg, code = 1) { console.error(`comment: ${msg}`); process.exit(code); }

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv.splice(i, 2)[1]; };
const nth = Number(opt("nth") ?? 0);
const onlySpace = opt("space");
const [cmd, line, reply] = argv;

const items = loadItems(config);
if (cmd === "list") {
  const open = items.filter((it) => it.comments.some((c) => !c.done) && (!onlySpace || it.file === projectFile(onlySpace)));
  if (!open.length) { console.log(ui[lang].noPending); process.exit(0); }
  for (const it of open) {
    console.log(`■ ${it.title}（${it.group ?? "未关联"}）`);
    for (const c of it.comments.filter((c) => !c.done)) console.log(`  ${c.date}：${c.text}`);
    console.log(`  整行：${listLocator(items, it)}\n`);
  }
  process.exit(0);
}

if (cmd !== "done" || !line) die("用法：list [--space S] | done \"<整行>\" [--nth N] \"<一句话回复>\"");
if (!reply) die("done 要带一句回复，告诉用户你怎么处理的（用户在面板上看得到）");
let selected;
try { selected = findItem(items, line, nth, onlySpace, lang); } catch (err) { die(err.message); }
const path = join(config.todoDir, selected.file);
for (let i = 0; i < 3; i++) {
  const cur = await Bun.file(path).text();
  const it = parse(cur).find((x) => x.line === line && x.nth === nth);
  if (!it) die(ui[lang].lineMissing);
  if (!it.comments.some((c) => !c.done)) die(ui[lang].noPendingItem);
  const next = resolveComments(cur, line, nth, ymd(new Date()), reply.replace(/\s*\n\s*/g, " "), lang);
  if ((await Bun.file(path).text()) !== cur) continue;
  await Bun.write(path, next);
  console.log(JSON.stringify({ resolved: it.comments.filter((c) => !c.done).length, item: it.title }));
  process.exit(0);
}
die("事项文件一直在被改，没写进去，请稍后重试");
