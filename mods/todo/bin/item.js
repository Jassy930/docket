#!/usr/bin/env bun
// bun bin/item.js accept|reject|confirm|comment "<整行>" [--nth N] [意见或评论]
// bun bin/item.js accept|reject|confirm|comment --title "<标题关键字>" [--space S] [意见或评论]
import { parse, toggle, unflag, addPromptLine, addComment, findSpace, slug, ymd } from "../todo.js";
import { tags, protocol, promptLine, wakeMessages, ui } from "../i18n.js";
import { readConfig, leaderGuide } from "./config.js";
import { findOwner } from "./lead.js";

const usage = '用法：bun bin/item.js accept|reject|confirm|comment ("<整行>" [--nth N] 或 --title "<关键字>" [--space S]) [意见或评论]';

function readArgs([cmd, ...args]) {
  const pos = [];
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--" && i === args.length - 2) {
      pos.push(args[i + 1]);
      break;
    } else if (["--title", "--space", "--nth"].includes(arg)) {
      const value = args[++i];
      if (!value?.trim() || value.startsWith("--")) throw new Error(`${arg} 缺少参数`);
      opts[arg.slice(2)] = value.trim();
    } else {
      pos.push(arg);
    }
  }
  if (!["accept", "reject", "confirm", "comment"].includes(cmd)) throw new Error(usage);
  const { title, space } = opts;
  const nth = Number(opts.nth ?? 0);
  if (title && opts.nth || space && !title || !Number.isSafeInteger(nth) || nth < 0) throw new Error(usage);
  const line = title ? null : pos.shift();
  if (!title && !line) throw new Error(usage);
  const needsNote = cmd === "reject" || cmd === "comment";
  if (pos.length !== (needsNote ? 1 : 0) || needsNote && !pos[0].trim()) throw new Error(usage);
  return { cmd, line, nth, title, space, note: pos[0]?.trim().replace(/\s*\n\s*/g, " ") };
}

export function selectItem(items, { line, nth = 0, title, space }) {
  if (title === undefined) {
    const item = items.find((it) => it.line === line && it.nth === nth);
    if (!item) throw new Error("找不到这条事项，请核对整行原文、缩进和 --nth");
    return item;
  }
  const token = space && slug(space);
  const matches = items.filter((it) => it.title.includes(title) && (!token || (it.space ?? it.group) === token));
  if (!matches.length) throw new Error(`找不到标题含「${title}」的事项`);
  if (matches.length > 1) {
    const lines = matches.map((it) => `${it.line}　--nth ${it.nth}`);
    throw new Error(`标题「${title}」匹配多条，请用整行和 --nth 选择：\n${lines.join("\n")}`);
  }
  return matches[0];
}

export function checkAction(cmd, it, lang = "zh") {
  if ((cmd === "accept" || cmd === "reject") && (it.done || !it.flags.includes(tags.acceptance)))
    throw new Error(ui[lang].mustReview(protocol[lang].tags.acceptance));
  if (cmd === "confirm" && !it.flags.includes(tags.approval)) throw new Error(ui[lang].mustConfirm(protocol[lang].tags.approval));
}

async function writeItem(args, { todoFile, lang }) {
  const { cmd, note } = args;
  for (let i = 0; i < 3; i++) {
    const cur = await Bun.file(todoFile).text();
    const items = parse(cur);
    const it = selectItem(items, args);
    checkAction(cmd, it, lang);
    const { line, nth } = it;
    const date = ymd(new Date());
    let next;
    switch (cmd) {
      case "accept": next = toggle(cur, line, nth, date); break;
      case "confirm": next = unflag(cur, line, nth, tags.approval); break;
      case "comment": next = addComment(cur, line, nth, date, note, lang); break;
      case "reject":
        next = addPromptLine(cur, line, nth, promptLine(lang, "feedback", date, note));
        next = unflag(next, line, nth, tags.acceptance);
        break;
    }
    if (await Bun.file(todoFile).text() !== cur) continue;
    await Bun.write(todoFile, next);
    // 去标签可能改变同一整行的出现序号，但追加意见不会改变事项的顺序。
    return { it: cmd === "reject" ? parse(next)[items.indexOf(it)] : it, date };
  }
  throw new Error("todo.md 一直在被改，本次没有写入，请稍后重试");
}

function run(...argv) {
  const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`${argv.slice(0, 2).join(" ")} 失败：${(r.stderr.toString() || r.stdout.toString()).trim()}`);
  return r.stdout.toString();
}

const blocked = (t) => (t.status?.state ?? t.status) === "blocked";

function notify(cmd, it, note, date, config) {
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
      msg = messages.comment(it.title, note, date, import.meta.dir, it.nth);
      break;
    case "reject": {
      const ag = it.agent && JSON.parse(run("hc", "ls", "--json")).terminals.find((t) => t.address === it.agent && t.state === "live");
      if (ag && !blocked(ag)) {
        run("bun", `${import.meta.dir}/dispatch.js`, it.line, "--nth", String(it.nth), "--to", it.agent);
        return `已发回原会话 ${it.agent}`;
      }
      const reason = ag ? ui[config.lang].originalBlocked(it.agent) : ui[config.lang].originalEnded;
      if (ag) console.error(`${reason}（blocked），改为通知负责会话`);
      msg = messages.reject(it.title, note, reason);
      break;
    }
  }
  const spaces = JSON.parse(run("herdr-app", "ls")).spaces;
  const sp = findSpace(spaces, it.space ?? it.group);
  const to = findOwner(sp, spaces, config);
  if (!to) throw new Error(`找不到项目负责会话或 ${config.hubSpace} 中带 todo.role=hub 的会话，未发通知`);
  const owner = JSON.parse(run("hc", "get", to, "--json"));
  if (blocked(owner)) throw new Error(`负责会话 ${to} 正停在对话框上（blocked），未发通知`);
  run("hc", "send", to, msg);
  return `已通知负责会话 ${to}`;
}

if (import.meta.main) {
  try {
    const config = readConfig();
    const args = readArgs(process.argv.slice(2));
    const { it, date } = await writeItem(args, config);
    console.log(`「${it.title}」已写入 todo.md`);
    console.log(notify(args.cmd, it, args.note, date, config));
  } catch (err) {
    console.error(`item: ${err.message}`);
    process.exitCode = 1;
  }
}
