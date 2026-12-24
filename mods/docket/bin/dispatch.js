#!/usr/bin/env bun
// bun bin/dispatch.js "<事项整行原文>" [--nth N] [--space 名称] [--agent key | --to 终端]
import { assignAgent, checkDispatch } from "./actions.js";
import { ui, dispatchTask } from "../i18n.js";
import { projectFile, slug } from "../todo.js";
import { launchArgs } from "../agents.js";
import { readConfig, loadItems, findItem, moveItem, readAgentCache, localMachine } from "./config.js";
import { sendToAgent, getAgent, findLead, findHub, projectFolder } from "./lead.js";
import { mapParents, taskContext } from "../map-source.js";

const config = readConfig();
const words = ui[config.lang];

function die(msg, code = 1) { console.error(`dispatch: ${msg}`); process.exit(code); }

function sh(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  const out = r.stdout.toString();
  if (r.exitCode !== 0) die(words.commandFailed(`${cmd} ${args[0]}`, r.stderr.toString() || out));
  return out;
}

function checked(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  const out = r.stdout.toString();
  if (r.exitCode !== 0) throw new Error(words.commandFailed(`${cmd} ${args[0]}`, r.stderr.toString() || out));
  return out;
}

function inSpace(address, space) {
  return Boolean(address && space?.tabs?.some((tab) => tab.terminals?.some((t) => t.terminal === address)));
}

function safeKill(address) {
  if (address) Bun.spawnSync(["hc", "kill", address], { stdout: "pipe", stderr: "pipe" });
}

function startChild(space, folder, title, launch, parent) {
  let holder;
  try {
    holder = JSON.parse(checked("herdr-app", "do", "tab.new", JSON.stringify({
      space: space.id, folder, name: title.slice(0, 16), argv: ["sh"], focus: false,
    })));
    if (!holder.tab || !holder.terminal) throw new Error("herdr-app 没有返回新 tab");
    const args = ["run", "--bg", "--json", "--cwd", folder,
      ...(space.machine ? ["--on", space.machine] : []),
      ...(parent ? ["--parent", parent] : ["--no-parent"]),
      "--label", "todo.managed=1", "--label", `herdr.space=${space.id}`,
      "--label", `herdr.tab=${holder.tab}`, ...launch.argv,
      ...(launch.task === undefined ? [] : [launch.task])];
    const child = JSON.parse(checked("hc", ...args));
    if (!child.address) throw new Error("hc 没有返回新终端");
    safeKill(holder.terminal);
    checked("herdr-app", "do", "tab.rename", JSON.stringify({ id: holder.tab, name: title.slice(0, 32) }));
    return { terminal: child.address, tab: holder.tab, parent };
  } catch (err) {
    safeKill(holder?.terminal);
    if (holder?.tab) Bun.spawnSync(["herdr-app", "do", "tab.close", JSON.stringify({ id: holder.tab, confirmed: true })], { stdout: "pipe", stderr: "pipe" });
    throw err;
  }
}

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv.splice(i, 2)[1]; };
const nth = Number(opt("nth") ?? 0);
const spaceName = opt("space");
const agent = opt("agent") ?? config.policy.defaultAgent;
const to = opt("to");
const map = argv.includes("--map");
if (map) argv.splice(argv.indexOf("--map"), 1);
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
  else if (!map && !to && spaceName) {
    const matches = items.filter((it) => it.line === line && it.nth === nth);
    if (!matches.some((it) => it.file === projectFile(spaceName)) && matches.some((it) => it.group === null))
      source = "_inbox";
  }
  item = findItem(items, line, nth, source, config.lang);
  if (map && (!spaceName || to && to !== item.agent)) die(words.mapBusy);
} catch (err) { die(err.message); }
try { checkDispatch(items, item, config.lang); }
catch (err) { die(err.message, err.exitCode); }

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
  if (map && item.group && slug(space.name) !== item.group) die(words.sessionSpace(to));
} else {
  if (item.agent && live.some((t) => t.address === item.agent))
    die(words.assigned(item.agent), 2);
  const token = spaceName ? slug(spaceName) : item.group;
  if (!token || token === "_inbox") die(words.spaceRequired);
  space = spaces.find((s) => slug(s.name) === token);
  if (!space) die(words.unknownSpace(token));
}

if (!to) {
  try { launchArgs(cache, space.machine ?? localMachine, config, agent, "", live); }
  catch (err) { die(err.message); }
  if (item.group === null) {
    try { item = moveItem(config, item, space.name, { withParent: true }); } catch (err) { die(err.message); }
  }
}
const lead = findLead(space);
const caller = process.env.HC_TERMINAL_ID;
const callerInfo = caller && live.find((t) => t.address === caller);
const callerAgent = inSpace(caller, space) && getAgent(caller, callerInfo);
const sourceText = await Bun.file(config.todoDir + "/" + item.file).text();
const ancestors = mapParents(sourceText, item, config.overviewGroups);
if (!ancestors) die(words.mapBusy);
const previousParent = to && live.find(t => t.address === to)?.parent;
const candidate = (ancestors[0] ?? (to ? previousParent :
  (!map && callerAgent ? caller : lead) ?? (!map ? findHub(spaces, config) : null))) || null;
const reportTo = candidate === to ? null : candidate;
const agentOnDuty = reportTo && getAgent(reportTo);
const parent = agentOnDuty ? reportTo : null;
if (!reportTo) console.error(map ? words.mapNoParent : words.noOwner(config.hubSpace));
else if (!agentOnDuty) console.error(words.reportPending(reportTo, words.sessionGone(reportTo)));
else if (agentOnDuty.status === "blocked") console.error(words.sessionBlocked(reportTo));
const reportCommand = reportTo ? `bun ${Bun.$.escape(import.meta.dir + "/report.js")} ${Bun.$.escape(reportTo)}` : null;
const childDispatchCommand = `bun ${Bun.$.escape(import.meta.dir + "/dispatch.js")}`;
const childSpace = Bun.$.escape(space.name);

// 不换行：task 是粘贴进去回车发送的，一段话最稳。
const attachSpace = item.group ?? (to ? "_inbox" : space.name);
const attachCommand = words.attachCommand(Bun.$.escape(import.meta.dir + "/attach.js"), Bun.$.escape(attachSpace));
const context = taskContext(sourceText, item, config.overviewGroups);
if (!context) die(words.mapBusy);
context.file = config.todoDir + "/" + item.file;
context.dependencies = item.deps.map(id => items.find(it => it.id === id) ?? { id });
const task = dispatchTask(config.lang, item, to, reportCommand, space.machine ? localMachine : null, null, attachCommand,
  childDispatchCommand, childSpace, context, { command: `bun ${Bun.$.escape(import.meta.dir + "/item.js")}`, space: Bun.$.escape(attachSpace) });

let res;
if (to) {
  try { await sendToAgent(to, task, words); }
  catch (err) { die(err.message, err.exitCode); }
  res = { terminal: to, tab: null };
} else {
  let launch;
  try { launch = launchArgs(cache, space.machine ?? localMachine, config, agent, task, live); }
  catch (err) { die(err.message); }
  try { res = startChild(space, projectFolder(space), item.title, launch, parent); }
  catch (err) { die(err.message); }
}

const wrote = await assignAgent(config, item, line, res.terminal);
if (!wrote) console.error("dispatch: " + words.assignWarning(res.terminal));
console.log(JSON.stringify({ terminal: res.terminal, agent: to ? null : agent, continued: Boolean(to), space: space.name, tab: res.tab,
  parent: to ? null : res.parent, reportTo, lead, wrote }));
