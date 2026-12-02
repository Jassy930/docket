#!/usr/bin/env bun
// bun bin/item.js accept|reject|confirm|comment "<整行>" [--nth N] [--space S] [意见或评论]
// bun bin/item.js accept|reject|confirm|comment --title "<标题关键字>" [--space S] [意见或评论]
import { join } from "node:path";
import { parseFile, toggle, unflag, addPromptLine, addComment, projectFile, slug, ymd } from "../todo.js";
import { tags, protocol, promptLine, wakeMessages, ui } from "../i18n.js";
import { readConfig, loadItems, findItem, moveItem, leaderGuide } from "./config.js";
import { findOwner, getAgent, sendToAgent } from "./lead.js";

const usage = '用法：bun bin/item.js accept|reject|confirm|comment ("<整行>" [--nth N] 或 --title "<关键字>") [--space S] [意见或评论] | move "<整行>" [--nth N] [--space S] --to <项目>';

function readArgs([cmd, ...args]) {
  const pos = [];
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--" && i === args.length - 2) {
      pos.push(args[i + 1]);
      break;
    } else if (["--title", "--space", "--nth", "--to"].includes(arg)) {
      const value = args[++i];
      if (!value?.trim() || value.startsWith("--")) throw new Error(`${arg} 缺少参数`);
      opts[arg.slice(2)] = value.trim();
    } else {
      pos.push(arg);
    }
  }
  if (!["accept", "reject", "confirm", "comment", "move"].includes(cmd)) throw new Error(usage);
  const { title, space, to } = opts;
  if (cmd === "move" ? (!to || title) : to) throw new Error(usage);
  const nth = Number(opts.nth ?? 0);
  if (title && opts.nth || !Number.isSafeInteger(nth) || nth < 0) throw new Error(usage);
  const line = title ? null : pos.shift();
  if (!title && !line) throw new Error(usage);
  const needsNote = cmd === "reject" || cmd === "comment";
  if (pos.length !== (needsNote ? 1 : 0) || needsNote && !pos[0].trim()) throw new Error(usage);
  return { cmd, line, nth, title, space, to, note: pos[0]?.trim().replace(/\s*\n\s*/g, " ") };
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

export function checkAction(cmd, it, lang = "zh") {
  if ((cmd === "accept" || cmd === "reject") && (it.done || !it.flags.includes(tags.acceptance)))
    throw new Error(ui[lang].mustReview(protocol[lang].tags.acceptance));
  if (cmd === "confirm" && !it.flags.includes(tags.approval)) throw new Error(ui[lang].mustConfirm(protocol[lang].tags.approval));
}

async function writeItem(args, selected, { todoDir, lang }) {
  const path = join(todoDir, selected.file);
  const { cmd, note } = args;
  for (let i = 0; i < 3; i++) {
    const cur = await Bun.file(path).text();
    const items = parseFile(selected.file, cur);
    const it = findItem(items, selected.line, selected.nth, null, lang);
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
    if (await Bun.file(path).text() !== cur) continue;
    await Bun.write(path, next);
    // 去标签可能改变同一整行的出现序号，但追加意见不会改变事项的顺序。
    return { it: cmd === "reject" ? parseFile(it.file, next)[items.indexOf(it)] : it, date };
  }
  throw new Error("事项文件一直在被改，本次没有写入，请稍后重试");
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
    const { it, date } = await writeItem(args, selected, config);
    console.log(`「${it.title}」已写入 ${it.file}`);
    console.log(await notify(args.cmd, it, args.note, date, config));
  } catch (err) {
    console.error(`item: ${err.message}`);
    process.exitCode = 1;
  }
}
