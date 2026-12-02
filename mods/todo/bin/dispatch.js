#!/usr/bin/env bun
// bun bin/dispatch.js "<事项整行原文>" [--nth N] [--space 名称] [--agent key | --to 终端]
import { join } from "node:path";
import { tags, protocol, ui, dispatchTask } from "../i18n.js";
import { projectFile, setAgent, slug, unmetDeps } from "../todo.js";
import { launchArgs } from "../agents.js";
import { readConfig, loadItems, findItem, moveItem, readAgentCache, localMachine } from "./config.js";
import { sendToAgent, getAgent, findLead, findHub, projectFolder } from "./lead.js";

const config = readConfig();
const words = ui[config.lang];

function die(msg, code = 1) { console.error(`dispatch: ${msg}`); process.exit(code); }

function sh(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  const out = r.stdout.toString();
  if (r.exitCode !== 0) die(words.commandFailed(`${cmd} ${args[0]}`, r.stderr.toString() || out));
  return out;
}

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv.splice(i, 2)[1]; };
const nth = Number(opt("nth") ?? 0);
const spaceName = opt("space");
const agent = opt("agent") ?? config.policy.defaultAgent;
const to = opt("to");
const fromInbox = argv.includes("--from-inbox");
if (fromInbox) argv.splice(argv.indexOf("--from-inbox"), 1);
const line = argv[0];
if (argv.includes("--prompt")) die(words.promptUsage);
if (!line) die(words.dispatchUsage);

const items = loadItems(config);
let item;
try {
  let source = spaceName;
  // 面板知道点的是收件箱；CLI 默认优先匹配目标项目里的同名行。
  if (fromInbox && !to && spaceName) source = "_inbox";
  else if (!to && spaceName) {
    const matches = items.filter((it) => it.line === line && it.nth === nth);
    if (!matches.some((it) => it.file === projectFile(spaceName)) && matches.some((it) => it.group === null))
      source = "_inbox";
  }
  item = findItem(items, line, nth, source, config.lang);
} catch (err) { die(err.message); }
if (item.done) die(words.alreadyDone);
if (item.flags.includes(tags.approval)) die(words.dispatchHeld(protocol[config.lang].tags.approval), 3);
const unmet = unmetDeps(items, item);
if (unmet.length) die(words.depsOpen(unmet.map((id) => {
  const dep = items.find((x) => x.id === id);
  return dep ? `${dep.title} (id:${id})` : words.depMissing(id);
}).join(config.lang === "zh" ? "、" : ", ")), 5);

let cache;
if (!to) {
  try { cache = readAgentCache(config.lang); } catch (err) { die(err.message); }
}
const live = JSON.parse(sh("hc", "ls", "--json")).terminals.filter((t) => t.state === "live");
const spaces = JSON.parse(sh("herdr-app", "ls")).spaces;
let space;
if (to) {
  const t = live.find((x) => x.address === to);
  if (!t) die(words.sessionGone(to));
  space = spaces.find((s) => s.tabs.some((tab) => tab.terminals.some((x) => x.terminal === to)));
  if (!space) die(words.sessionSpace(to));
} else {
  if (item.agent && live.some((t) => t.address === item.agent))
    die(words.assigned(item.agent), 2);
  const token = spaceName ? slug(spaceName) : item.group;
  if (!token || token === "_inbox") die(words.spaceRequired);
  space = spaces.find((s) => slug(s.name) === token);
  if (!space) die(words.unknownSpace(token));
}

const lead = findLead(space);
const owner = lead ?? findHub(spaces, config);
const agentOnDuty = owner && getAgent(owner);
const reportTo = agentOnDuty ? owner : null;
if (!reportTo) console.error(words.noOwner(config.hubSpace));
else if (agentOnDuty.status === "blocked") console.error(words.sessionBlocked(owner));
const reportCommand = reportTo && reportTo !== to
  ? `bun ${Bun.$.escape(import.meta.dir + "/lead.js")} --owner ${Bun.$.escape(space.name)} --send` : null;

// 不换行：task 是粘贴进去回车发送的，一段话最稳。
const task = dispatchTask(config.lang, item, to, reportCommand, space.machine ? localMachine : null);

let res;
if (to) {
  try { await sendToAgent(to, task, words); }
  catch (err) { die(err.message, err.exitCode); }
  res = { terminal: to, tab: null };
} else {
  let launch;
  try { launch = launchArgs(cache, space.machine ?? localMachine, config, agent, task, live); }
  catch (err) { die(err.message); }
  if (item.group === null) {
    try { item = moveItem(config, item, space.name, { withParent: true }); } catch (err) { die(err.message); }
  }
  res = JSON.parse(sh("herdr-app", "do", "tab.new", JSON.stringify({
    space: space.id, folder: projectFolder(space), name: item.title.slice(0, 16),
    ...launch, focus: false,
  })));
  if (!res.terminal) die(words.noTerminal(JSON.stringify(res)));
  // 会话已经启动，标签失败也要继续写回 agent:，避免重复派发。
  const tag = Bun.spawnSync(["hc", "label", res.terminal, "todo.managed=1"], { stdout: "pipe", stderr: "pipe" });
  if (tag.exitCode !== 0) console.error("dispatch: " + words.labelWarning(res.terminal, tag.stderr.toString() || tag.stdout.toString()));
}

// 写回 agent:<终端>。写之前再读一次，文件被面板或别人改过就基于新内容重做；行没了只提示。
const path = join(config.todoDir, item.file);
let wrote = false;
for (let i = 0; i < 3 && !wrote; i++) {
  const cur = await Bun.file(path).text();
  const next = setAgent(cur, line, item.nth, res.terminal);
  // 没变化：要么这一行本来就记着这个会话（续推时常见，算成功），要么这一行没了。
  if (next === cur) { wrote = line.includes(`agent:${res.terminal}`) && cur.split("\n").filter((l) => l === line).length > item.nth; break; }
  if ((await Bun.file(path).text()) !== cur) continue;
  await Bun.write(path, next);
  wrote = true;
}
if (!wrote) console.error("dispatch: " + words.assignWarning(res.terminal));
console.log(JSON.stringify({ terminal: res.terminal, agent: to ? null : agent, continued: Boolean(to), space: space.name, tab: res.tab, reportTo, lead, wrote }));
