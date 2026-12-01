#!/usr/bin/env bun
// bun bin/dispatch.js "<事项整行原文>" [--nth N] [--space 名称] [--agent key | --to 终端]
import { parse, setAgent, slug, unmetDeps } from "../todo.js";
import { launchArgs } from "../agents.js";
import { readConfig, readAgentCache, localMachine } from "./config.js";
import { findLead, findHub, projectFolder } from "./lead.js";

const config = readConfig();
const TODO = config.todoFile;

function die(msg, code = 1) { console.error(`dispatch: ${msg}`); process.exit(code); }

function sh(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  const out = r.stdout.toString();
  if (r.exitCode !== 0) die(`${cmd} ${args[0]} 失败：${r.stderr.toString() || out}`);
  return out;
}

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv.splice(i, 2)[1]; };
const nth = Number(opt("nth") ?? 0);
const spaceName = opt("space");
const agent = opt("agent") ?? config.policy.defaultAgent;
const to = opt("to");
const line = argv[0];
if (argv.includes("--prompt")) die("不再支持 --prompt：把 prompt 写进 todo.md 这条事项下面的 \"> \" 引用行，再派发");
if (!line) die("用法：bun bin/dispatch.js \"<事项整行原文>\" [--nth N] [--space NAME] [--agent key] | --to <终端>");

const text = await Bun.file(TODO).text();
const items = parse(text);
const item = items.find((it) => it.line === line && it.nth === nth);
if (!item) die("todo.md 里找不到这一行（要整行原文，包括缩进和标记）");
if (item.done) die("这条已经完成了");
if (item.flags.includes("待确认")) die("这条带 #待确认，用户确认（去掉标签）之后才能派发", 3);
const unmet = unmetDeps(items, item);
if (unmet.length) die(`依赖还没完成：${unmet.map((id) => {
  const dep = items.find((x) => x.id === id);
  return dep ? `「${dep.title}」(id:${id})` : `id:${id}（找不到）`;
}).join("、")}。完成后再派发，或者去掉这条的 dep:`, 5);

let cache;
if (!to) {
  try { cache = readAgentCache(); } catch (err) { die(err.message); }
}
const live = JSON.parse(sh("hc", "ls", "--json")).terminals.filter((t) => t.state === "live");
const spaces = JSON.parse(sh("herdr-app", "ls")).spaces;
let space;
if (to) {
  const t = live.find((x) => x.address === to);
  if (!t) die(`会话 ${to} 不存在或已经结束`);
  if ((t.status?.state ?? t.status) === "blocked") die(`会话 ${to} 正停在对话框上（blocked），先去处理，再发`, 4);
  space = spaces.find((s) => s.tabs.some((tab) => tab.terminals.some((x) => x.terminal === to)));
  if (!space) die(`找不到会话 ${to} 所在的 space`);
} else {
  if (item.agent && live.some((t) => t.address === item.agent))
    die(`已经有 agent ${item.agent} 在处理这条（要在原会话里继续，用 --to ${item.agent}）`, 2);
  const token = spaceName ? slug(spaceName) : item.space ?? item.group;
  if (!token) die("事项没有 space:，用 --space <名字> 指定开在哪个 space");
  space = spaces.find((s) => slug(s.name) === token);
  if (!space) die(`找不到 space「${token}」`);
}

const lead = findLead(space);
const reportTo = lead ?? findHub(spaces, config);

// 不换行：task 是粘贴进去回车发送的，一段话最稳。
const task = [
  to ? "接下来请推进这条 todo 事项：" : "",
  // 有 prompt 用“标题。prompt”，没有用“标题。详情”；换行压成空格，task 要一段话。
  [item.title, item.prompt || item.detail].filter(Boolean).join("。").replace(/\s*\n\s*/g, " "),
  `（这是 todo 事项「${item.title}」。`,
  // 对方自己就是负责会话时，不用叫它向自己汇报。
  reportTo && reportTo !== to ? `完成、卡住或需要用户拍板时，用 hc send ${reportTo} "<事项标题>：<一句话结论或问题>" 汇报。` : "",
  "不要启动其他 agent；不要改 todo.md 里这条事项的 agent:、#待确认、#介入、#待验收 标记。）",
].join("");

let res;
if (to) {
  // 对方刚启动、输出还没稳定时 hc 会拒收（什么都没打进去），等一等再试，最多约 30 秒。
  for (let i = 0; ; i++) {
    const r = Bun.spawnSync(["hc", "send", to, task], { stdout: "pipe", stderr: "pipe" });
    if (r.exitCode === 0) break;
    const err = r.stderr.toString();
    if (i >= 15 || !err.includes("still starting")) die(`hc send 失败：${err}`);
    await Bun.sleep(2000);
  }
  res = { terminal: to, tab: null };
} else {
  let launch;
  try { launch = launchArgs(cache, space.machine ?? localMachine, config, agent, task, live); }
  catch (err) { die(err.message); }
  res = JSON.parse(sh("herdr-app", "do", "tab.new", JSON.stringify({
    space: space.id, folder: projectFolder(space), name: item.title.slice(0, 16),
    ...launch, focus: false,
  })));
  if (!res.terminal) die(`tab.new 没返回终端：${JSON.stringify(res)}`);
  // 会话已经启动，标签失败也要继续写回 agent:，避免重复派发。
  const tag = Bun.spawnSync(["hc", "label", res.terminal, "todo.managed=1"], { stdout: "pipe", stderr: "pipe" });
  if (tag.exitCode !== 0) console.error(`dispatch: ${res.terminal} 已启动，未能打上 todo.managed=1：${tag.stderr.toString() || tag.stdout.toString()}`);
}

// 写回 agent:<终端>。写之前再读一次，文件被面板或别人改过就基于新内容重做；行没了只提示。
let wrote = false;
for (let i = 0; i < 3 && !wrote; i++) {
  const cur = await Bun.file(TODO).text();
  const next = setAgent(cur, line, nth, res.terminal);
  // 没变化：要么这一行本来就记着这个会话（续推时常见，算成功），要么这一行没了。
  if (next === cur) { wrote = line.includes(`agent:${res.terminal}`) && cur.split("\n").includes(line); break; }
  if ((await Bun.file(TODO).text()) !== cur) continue;
  await Bun.write(TODO, next);
  wrote = true;
}
if (!wrote) console.error(`dispatch: agent ${res.terminal} 已启动，但没能在 todo.md 里写上 agent:${res.terminal}（这一行变了），请手动补上`);
console.log(JSON.stringify({ terminal: res.terminal, agent: to ? null : agent, continued: Boolean(to), space: space.name, tab: res.tab, reportTo, lead, wrote }));
