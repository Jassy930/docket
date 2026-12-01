#!/usr/bin/env bun
// 项目里“要用户拍板”的事怎么流转。每个 space：leader（todo.role=lead）+ 可选联络员（todo.role=liaison）+ 执行会话。
// leader 不停下来问用户：把要拍板的事写成 #介入 事项，下面用 "> " 行写给联络员的上下文（背景、选项、建议、不回复时的默认），
// 然后 ask，继续干活。联络员和用户沟通，用户定了以后 answer：写回决定、去掉 #介入、通知 leader。
//
//   bun bin/decide.js list [--space <space>]                 未决的 #介入（不给 space 就是所有项目），带上下文
//   bun bin/decide.js ask "<事项整行原文>" [--nth N]          leader 用：通知本项目的联络员
//   bun bin/decide.js answer "<事项整行原文>" [--nth N] "<决定>"
//                                                            联络员用：写回 "> 决定（日期，用户）：…"，去掉 #介入，通知 leader
//   bun bin/decide.js start-liaison <space>                  在这个 space 里启动配置的联络员并打上 todo.role=liaison
import { parse, unflag, addPromptLine, ymd, slug } from "../todo.js";
import { findRole, projectFolder, findOwner } from "./lead.js";
import { readAgentCache, readConfig, localMachine } from "./config.js";
import { launchArgs } from "../agents.js";

const config = readConfig();
const TODO = config.todoFile;

function die(msg, code = 1) { console.error(`decide: ${msg}`); process.exit(code); }
function sh(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) die(`${cmd} ${args[0]} 失败：${r.stderr.toString() || r.stdout.toString()}`);
  return r.stdout.toString();
}
// 发消息前确认对方没停在对话框上（发过去会被当成对话框的回答）。
function send(to, msg) {
  const st = JSON.parse(sh("hc", "get", to, "--json")).status;
  if ((st?.state ?? st) === "blocked") die(`${to} 正停在对话框上，消息没发。请先去处理它，再重试`, 4);
  sh("hc", "send", to, msg);
}

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv.splice(i, 2)[1]; };
const nth = Number(opt("nth") ?? 0);
const onlySpace = opt("space");
const [cmd, line, decision] = argv;

if (cmd === "start-liaison" && !config.policy.liaisonAgent)
  die("未配置联络员。请给事项标记 #介入，面板会提醒用户", 2);

const spaces = cmd === "ask" && !config.policy.liaisonAgent
  ? [] : JSON.parse(sh("herdr-app", "ls")).spaces;
const spaceOf = (it) => spaces.find((s) => slug(s.name) === (it.space ?? it.group)) ?? null;
const leaderOf = (it) => findOwner(spaceOf(it), spaces, config);

if (cmd === "start-liaison") {
  const sp = spaces.find((s) => slug(s.name) === slug(line ?? ""));
  if (!sp) die(`找不到 space「${line}」`);
  const had = findRole(sp, "liaison");
  if (had) die(`${sp.name} 已经有联络员 ${had}`, 2);
  const task = `你是 ${sp.name} 项目的联络员。请用 bun "${import.meta.path}" list --space "${slug(sp.name)}" 查看本项目的 #介入 事项，向用户说明背景、选项和建议。用户决定后，用同一脚本的 answer 命令写回事项。`;
  let launch;
  try {
    const cache = readAgentCache();
    const live = JSON.parse(sh("hc", "ls", "--json")).terminals;
    launch = launchArgs(cache, sp.machine ?? localMachine, config, config.policy.liaisonAgent, task, live);
  } catch (err) { die(err.message); }
  const res = JSON.parse(sh("herdr-app", "do", "tab.new", JSON.stringify({
    space: sp.id, folder: projectFolder(sp), name: "联络员",
    ...launch, focus: false,
  })));
  if (!res.terminal) die(`tab.new 没返回终端：${JSON.stringify(res)}`);
  sh("hc", "label", res.terminal, "todo.role=liaison");
  console.log(JSON.stringify({ liaison: res.terminal, space: sp.name }));
  process.exit(0);
}

const items = parse(await Bun.file(TODO).text());

if (cmd === "list") {
  const open = items.filter((it) => !it.done && it.flags.includes("介入") && (!onlySpace || (it.space ?? it.group) === slug(onlySpace)));
  if (!open.length) { console.log("没有待拍板的 #介入 事项。"); process.exit(0); }
  for (const it of open) {
    console.log(`■ ${it.title}`);
    console.log(`  项目：${it.space ?? it.group ?? "未关联"}${it.parent ? ` / ${it.parent}` : ""}　leader：${leaderOf(it) ?? "（无）"}${it.agent ? `　关联会话：${it.agent}` : ""}${it.due ? `　截止：${it.due}` : ""}`);
    if (it.detail) console.log(`  现状：${it.detail.replace(/\n/g, " ")}`);
    if (it.prompt) console.log(`  上下文：\n${it.prompt.split("\n").map((l) => `    ${l}`).join("\n")}`);
    else console.log("  上下文：（leader 没写选项和建议，先 hc send leader 问清楚再找用户）");
    console.log(`  整行：${it.line}${it.nth ? `　--nth ${it.nth}` : ""}\n`);
  }
  process.exit(0);
}

if (!line || !["ask", "answer"].includes(cmd)) die("用法：list [--space S] | ask \"<整行>\" [--nth N] | answer \"<整行>\" [--nth N] \"<决定>\" | start-liaison <space>");
const it = items.find((x) => x.line === line && x.nth === nth);
if (!it) die("todo.md 里找不到这一行（要整行原文，包括缩进和标记）");
if (!it.flags.includes("介入")) die("这条不带 #介入");

if (cmd === "ask") {
  if (!config.policy.liaisonAgent) {
    console.log("未配置联络员。事项已标记 #介入，面板会提醒用户。");
    process.exit(0);
  }
  const sp = spaceOf(it);
  const liaison = sp && findRole(sp, "liaison");
  if (!liaison) die(`${sp?.name ?? "这个项目"} 没有联络员（bun bin/decide.js start-liaison <space> 可以启动一个）。事项已经是 #介入，面板会提醒用户`, 2);
  send(liaison, `新的待拍板事项：「${it.title}」。请用 bun "${import.meta.path}" list --space ${slug(sp.name)} 看上下文，整理好等用户来。`);
  console.log(JSON.stringify({ notified: liaison }));
  process.exit(0);
}

// answer：写回决定、去掉 #介入，再通知 leader。写之前再读一次，文件刚被改过就基于新内容重来。
if (!decision) die("answer 要带上决定的内容");
const note = `决定（${ymd(new Date())}，用户）：${decision.replace(/\s*\n\s*/g, " ")}`;
let wrote = false;
for (let i = 0; i < 3 && !wrote; i++) {
  const cur = await Bun.file(TODO).text();
  if (!parse(cur).some((x) => x.line === line && x.nth === nth)) die("这一行刚被改过或删掉了，决定没有写回。请重新 list 后再试");
  const next = unflag(addPromptLine(cur, line, nth, note), line, nth, "介入");
  if ((await Bun.file(TODO).text()) !== cur) continue;
  await Bun.write(TODO, next);
  wrote = true;
}
if (!wrote) die("todo.md 一直在被改，决定没有写回，请稍后重试");
const leader = leaderOf(it);
if (leader) send(leader, `用户拍板了「${it.title}」：${decision}。决定已写进 todo.md 这条事项的 prompt，#介入 已去掉，请重读后推进。`);
console.log(JSON.stringify({ written: true, notified: leader }));
