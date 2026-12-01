#!/usr/bin/env bun
// 用户评论的处理。用户在面板上评论一条事项：评论记成 "> 用户评论（日期，待处理）：…"，并通知这条事项的 leader。
// leader 处理完（改事项、调派发、或者走 #介入 请用户再定）后用 done 标记，用户在面板上能看到“已处理”和回复。
//
//   bun bin/comment.js list [--space <space>]                          还没处理的评论（leader 巡检时查漏）
//   bun bin/comment.js done "<事项整行原文>" [--nth N] "<一句话回复>"    把这条事项的待处理评论标为已处理，并写上回复
import { readConfig } from "./config.js";
import { parse, resolveComments, ymd, slug } from "../todo.js";

const TODO = readConfig().todoFile;
function die(msg, code = 1) { console.error(`comment: ${msg}`); process.exit(code); }

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv.splice(i, 2)[1]; };
const nth = Number(opt("nth") ?? 0);
const onlySpace = opt("space");
const [cmd, line, reply] = argv;

if (cmd === "list") {
  const items = parse(await Bun.file(TODO).text())
    .filter((it) => it.comments.some((c) => !c.done) && (!onlySpace || (it.space ?? it.group) === slug(onlySpace)));
  if (!items.length) { console.log("没有待处理的用户评论。"); process.exit(0); }
  for (const it of items) {
    console.log(`■ ${it.title}（${it.space ?? it.group ?? "未关联"}）`);
    for (const c of it.comments.filter((c) => !c.done)) console.log(`  ${c.date}：${c.text}`);
    console.log(`  整行：${it.line}${it.nth ? `　--nth ${it.nth}` : ""}\n`);
  }
  process.exit(0);
}

if (cmd !== "done" || !line) die("用法：list [--space S] | done \"<整行>\" [--nth N] \"<一句话回复>\"");
if (!reply) die("done 要带一句回复，告诉用户你怎么处理的（用户在面板上看得到）");
for (let i = 0; i < 3; i++) {
  const cur = await Bun.file(TODO).text();
  const it = parse(cur).find((x) => x.line === line && x.nth === nth);
  if (!it) die("todo.md 里找不到这一行（要整行原文；你刚改过这条的话，用改过之后的整行）");
  if (!it.comments.some((c) => !c.done)) die("这条事项没有待处理的评论");
  const next = resolveComments(cur, line, nth, ymd(new Date()), reply.replace(/\s*\n\s*/g, " "));
  if ((await Bun.file(TODO).text()) !== cur) continue;
  await Bun.write(TODO, next);
  console.log(JSON.stringify({ resolved: it.comments.filter((c) => !c.done).length, item: it.title }));
  process.exit(0);
}
die("todo.md 一直在被改，没写进去，请稍后重试");
