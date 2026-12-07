#!/usr/bin/env bun
//   bun bin/comment.js list [--space <space>]                          还没处理的评论（leader 巡检时查漏）
//   bun bin/comment.js done "<事项整行原文>" [--nth N] "<一句话回复>"    把这条事项的待处理评论标为已处理，并写上回复
import { resolveComment } from "./actions.js";
import { ui } from "../i18n.js";
import { readConfig, findItem, listLocator, loadItems } from "./config.js";
import { ymd, projectFile } from "../todo.js";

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
try { console.log(JSON.stringify(await resolveComment(config, selected, reply, ymd(new Date())))); }
catch (err) { die(err.message); }
