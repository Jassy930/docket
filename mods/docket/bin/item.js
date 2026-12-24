#!/usr/bin/env bun
// bun bin/item.js accept|reject|confirm|comment "<整行>" [--nth N] [--space S] [意见或评论]
// bun bin/item.js accept|reject|confirm|comment --title "<标题关键字>" [--space S] [意见或评论]
// bun bin/item.js status ("<整行>" [--nth N] 或 --title "<关键字>") [--space S] "<现状>" [--report "<汇报>"]
//   改写或插入详情第一行的现状，可选追加一条汇报；只写文件，不通知任何会话。
// accept|confirm 加 --reason "<验证与判断依据>" 由负责会话自主处理，只写文件并记录实际汇报者。
import { writeItem } from "./actions.js";
export { checkAction } from "./actions.js";
import { projectFile, slug, ymd } from "../todo.js";
import { wakeMessages, ui } from "../i18n.js";
import { readConfig, loadItems, findItem, moveItem, leaderGuide } from "./config.js";
import { findOwner, getAgent, sendToAgent } from "./lead.js";

const usage = '用法：bun bin/item.js accept|reject|confirm|comment ("<整行>" [--nth N] 或 --title "<关键字>") [--space S] [意见或评论] [--reason "<自主确认或验收依据>"] | status (…同上) [--space S] "<现状>" [--report "<汇报>"] | move "<整行>" [--nth N] [--space S] --to <项目>';

export function readArgs([cmd, ...args]) {
  const pos = [];
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--" && i === args.length - 2) {
      pos.push(args[i + 1]);
      break;
    } else if (["--title", "--space", "--nth", "--to", "--report", "--reason"].includes(arg)) {
      const value = args[++i];
      if (!value?.trim() || value.startsWith("--")) throw new Error(`${arg} 缺少参数`);
      opts[arg.slice(2)] = value.trim();
    } else {
      pos.push(arg);
    }
  }
  if (!["accept", "reject", "confirm", "comment", "status", "move"].includes(cmd)) throw new Error(usage);
  const { title, space, to, report, reason } = opts;
  if (reason && cmd !== "accept" && cmd !== "confirm") throw new Error(usage);
  if (report && cmd !== "status") throw new Error(usage);
  if (cmd === "move" ? (!to || title) : to) throw new Error(usage);
  const nth = Number(opts.nth ?? 0);
  if (title && opts.nth || !Number.isSafeInteger(nth) || nth < 0) throw new Error(usage);
  const line = title ? null : pos.shift();
  if (!title && !line) throw new Error(usage);
  const needsNote = cmd === "reject" || cmd === "comment" || cmd === "status";
  if (pos.length !== (needsNote ? 1 : 0) || needsNote && !pos[0].trim()) throw new Error(usage);
  const note = pos[0]?.trim().replace(/\s*\n\s*/g, " ");
  return { cmd, line, nth, title, space, to, reason: reason?.replace(/\s*\n\s*/g, " "), note: cmd === "status" ? { status: note, report: report?.replace(/\s*\n\s*/g, " ") } : note };
}

export function selectItem(items, { line, nth = 0, title, space }, lang = "zh") {
  if (title === undefined) return findItem(items, line, nth, space, lang);
  const matches = items.filter((it) => it.title.includes(title) && (!space || it.file === projectFile(space)));
  if (!matches.length) throw new Error(`找不到标题含「${title}」的事项`);
  if (matches.length > 1) {
    const lines = matches.map((it) => `${it.line}　--nth ${it.nth}　--space ${Bun.$.escape(it.file.slice(0, -3))}`);
    throw new Error(`标题「${title}」匹配多条，请用整行和 --nth 选择：\n${lines.join("\n")}`);
  }
  return matches[0];
}

function run(...argv) {
  const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`${argv.slice(0, 2).join(" ")} 失败：${(r.stderr.toString() || r.stdout.toString()).trim()}`);
  return r.stdout.toString();
}

async function notify(cmd, it, note, date, config) {
  const messages = wakeMessages(config.lang, leaderGuide);
  let msg;
  switch (cmd) {
    case "accept":
      msg = messages.accept(it.title);
      break;
    case "confirm":
      msg = messages.confirm(it.title);
      break;
    case "comment":
      msg = messages.comment(it.title, note, date, import.meta.dir, it.nth, it.group ?? "_inbox");
      break;
    case "reject": {
      const ag = it.agent && getAgent(it.agent);
      if (ag && ag.status !== "blocked") {
        run("bun", `${import.meta.dir}/dispatch.js`, it.line, "--nth", String(it.nth), "--space", it.file.slice(0, -3), "--to", it.agent);
        return `已发回原会话 ${it.agent}`;
      }
      const reason = ag ? ui[config.lang].originalBlocked(it.agent) : ui[config.lang].originalEnded;
      if (ag) console.error(`${reason}（blocked），改为通知负责会话`);
      msg = messages.reject(it.title, note, reason);
      break;
    }
  }
  const spaces = JSON.parse(run("herdr-app", "ls")).spaces;
  const sp = spaces.find((s) => slug(s.name) === it.group);
  const to = findOwner(sp, spaces, config, ui[config.lang]);
  if (!to) throw new Error(ui[config.lang].noOwner(config.hubSpace));
  await sendToAgent(to, msg, ui[config.lang]);
  return `已通知负责会话 ${to}`;
}

if (import.meta.main) {
  try {
    const config = readConfig();
    const args = readArgs(process.argv.slice(2));
    const selected = selectItem(loadItems(config), args, config.lang);
    if (args.cmd === "move") {
      if (args.to !== "_inbox") {
        const spaces = JSON.parse(run("herdr-app", "ls")).spaces;
        if (!spaces.some((sp) => slug(sp.name) === slug(args.to))) throw Error(ui[config.lang].unknownSpace(args.to));
      }
      const moved = moveItem(config, selected, args.to);
      console.log(JSON.stringify({ file: moved.file, line: moved.line, nth: moved.nth }));
      process.exit(0);
    }
    const note = args.reason ? { reason: args.reason, actor: process.env.HC_TERMINAL_ID || "leader" } : args.note;
    const { it, date } = await writeItem(config, selected, args.cmd, note, ymd(new Date()));
    console.log(`「${it.title}」已写入 ${it.file}`);
    if (args.cmd === "status" || args.reason) process.exit(0);
    console.log(await notify(args.cmd, it, args.note, date, config));
  } catch (err) {
    console.error(`item: ${err.message}`);
    process.exitCode = 1;
  }
}
