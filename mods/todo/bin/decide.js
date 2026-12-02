#!/usr/bin/env bun
//   bun bin/decide.js list [--space <space>]
//   bun bin/decide.js ask "<事项整行原文>" [--nth N]          leader 用：通知本项目的联络员
//   bun bin/decide.js answer "<事项整行原文>" [--nth N] "<决定>"
//   bun bin/decide.js start-liaison <space>                  在这个 space 里启动配置的联络员并打上 todo.role=liaison
import { tags, protocol, promptLine, wakeMessages, ui } from "../i18n.js";
import { parse, unflag, addPromptLine, ymd, slug } from "../todo.js";
import { getAgent, sendToAgent, findRole, projectFolder, findOwner } from "./lead.js";
import { readAgentCache, readConfig, localMachine, leaderGuide, liaisonGuide } from "./config.js";
import { launchArgs } from "../agents.js";

const config = readConfig();
const TODO = config.todoFile;
const words = ui[config.lang];
const tag = protocol[config.lang].tags.intervention;

function die(msg, code = 1) { console.error(`decide: ${msg}`); process.exit(code); }
function sh(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) die(`${cmd} ${args[0]} 失败：${r.stderr.toString() || r.stdout.toString()}`);
  return r.stdout.toString();
}
async function send(to, msg) {
  try { await sendToAgent(to, msg, words); }
  catch (err) { die(err.message, err.exitCode); }
}

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv.splice(i, 2)[1]; };
const nth = Number(opt("nth") ?? 0);
const onlySpace = opt("space");
const [cmd, line, decision] = argv;

if (cmd === "start-liaison" && !config.policy.liaisonAgent)
  die(words.needsLiaison(`#${tag}`), 2);

const spaces = cmd === "ask" && !config.policy.liaisonAgent
  ? [] : JSON.parse(sh("herdr-app", "ls")).spaces;
const spaceOf = (it) => spaces.find((s) => slug(s.name) === (it.space ?? it.group)) ?? null;
const leaderOf = (it) => findOwner(spaceOf(it), spaces, config, cmd === "answer" ? words : null);

if (cmd === "start-liaison") {
  const sp = spaces.find((s) => slug(s.name) === slug(line ?? ""));
  if (!sp) die(words.unknownSpace(line));
  const had = findRole(sp, "liaison");
  const incumbent = had && getAgent(had);
  if (incumbent?.status === "blocked") die(words.sessionBlocked(had), 4);
  if (incumbent) die(`${sp.name} 已经有联络员 ${had}`, 2);
  const task = words.liaisonTask(sp.name, import.meta.path, slug(sp.name), tag, liaisonGuide);
  let launch;
  try {
    const cache = readAgentCache(config.lang);
    const live = JSON.parse(sh("hc", "ls", "--json")).terminals;
    launch = launchArgs(cache, sp.machine ?? localMachine, config, config.policy.liaisonAgent, task, live);
  } catch (err) { die(err.message); }
  const res = JSON.parse(sh("herdr-app", "do", "tab.new", JSON.stringify({
    space: sp.id, folder: projectFolder(sp), name: words.liaison,
    ...launch, focus: false,
  })));
  if (!res.terminal) die(words.noTerminal(JSON.stringify(res)));
  sh("hc", "label", res.terminal, "todo.role=liaison");
  console.log(JSON.stringify({ liaison: res.terminal, space: sp.name }));
  process.exit(0);
}

const items = parse(await Bun.file(TODO).text());

if (cmd === "list") {
  const open = items.filter((it) => !it.done && it.flags.includes(tags.intervention) && (!onlySpace || (it.space ?? it.group) === slug(onlySpace)));
  if (!open.length) { console.log(words.noDecisions(`#${tag}`)); process.exit(0); }
  for (const it of open) {
    console.log(`■ ${it.title}`);
    console.log(`  项目：${it.space ?? it.group ?? "未关联"}${it.parent ? ` / ${it.parent}` : ""}　leader：${leaderOf(it) ?? "（无）"}${it.agent ? `　关联会话：${it.agent}` : ""}${it.due ? `　截止：${it.due}` : ""}`);
    if (it.detail) console.log(`  现状：${it.detail.replace(/\n/g, " ")}`);
    if (it.prompt) console.log(`  上下文：\n${it.prompt.split("\n").map((l) => `    ${l}`).join("\n")}`);
    else console.log(`  上下文：（leader 没写选项和建议，先用 bun ${Bun.$.escape(import.meta.dir + "/lead.js")} --owner ${Bun.$.escape(it.space ?? it.group ?? "")} --send "<问题>" 问清楚再找用户）`);
    console.log(`  整行：${it.line}${it.nth ? `　--nth ${it.nth}` : ""}\n`);
  }
  process.exit(0);
}

if (!line || !["ask", "answer"].includes(cmd)) die("用法：list [--space S] | ask \"<整行>\" [--nth N] | answer \"<整行>\" [--nth N] \"<决定>\" | start-liaison <space>");
const it = items.find((x) => x.line === line && x.nth === nth);
if (!it) die(words.lineMissing);
if (!it.flags.includes(tags.intervention)) die(words.mustDecide(tag));

if (cmd === "ask") {
  if (!config.policy.liaisonAgent) {
    console.log(words.panelNotifies(`#${tag}`));
    process.exit(0);
  }
  const sp = spaceOf(it);
  const liaison = sp && findRole(sp, "liaison", words);
  if (!liaison) die(words.missingLiaison(sp?.name ?? (it.space ?? it.group ?? "—"), tag), 2);
  await send(liaison, words.askLiaison(it.title, import.meta.path, slug(sp.name), liaisonGuide));
  console.log(JSON.stringify({ notified: liaison }));
  process.exit(0);
}

// Re-read before writing because the panel may have edited the item.
if (!decision) die("answer 要带上决定的内容");
const note = promptLine(config.lang, "decision", ymd(new Date()), decision, "user");
let wrote = false;
for (let i = 0; i < 3 && !wrote; i++) {
  const cur = await Bun.file(TODO).text();
  if (!parse(cur).some((x) => x.line === line && x.nth === nth)) die("这一行刚被改过或删掉了，决定没有写回。请重新 list 后再试");
  const next = unflag(addPromptLine(cur, line, nth, note), line, nth, tags.intervention);
  if ((await Bun.file(TODO).text()) !== cur) continue;
  await Bun.write(TODO, next);
  wrote = true;
}
if (!wrote) die("todo.md 一直在被改，决定没有写回，请稍后重试");
const leader = leaderOf(it);
if (leader) await send(leader, wakeMessages(config.lang, leaderGuide).decision(it.title, decision));
else console.error(words.noOwner(config.hubSpace));
console.log(JSON.stringify({ written: true, notified: leader }));
