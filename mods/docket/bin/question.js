#!/usr/bin/env bun
// 独立问答不进入项目 leader 的待处理评论。
import { readFile, writeFile } from "node:fs/promises";
import { readConfig, findItem } from "./config.js";
import { sendToAgent } from "./lead.js";
import { addPromptLine, parseFile, projectFile, slug, ymd } from "../todo.js";
import { promptLine, protocol, ui } from "../i18n.js";

const [action, group, line, nth, to, text] = process.argv.slice(2);
const { lang, todoDir } = readConfig(), words = ui[lang];
const question = action === "ask", file = projectFile(group), path = todoDir + "/" + file;
const note = text?.trim().replace(/\s*\n\s*/g, " ");
function locate(source) {
  const item = findItem(parseFile(file, source), line, Number(nth), group, lang);
  if (!to || item.agent !== to) throw Error(words.mapBusy);
  return item;
}

let sent = false;
try {
  if (!note || !group || !question && (action !== "reply" || process.env.HC_TERMINAL_ID !== to)) throw Error(words.mapBusy);
  const it = locate(await readFile(path, "utf8"));
  if (question) {
    const spaces = JSON.parse(Bun.spawnSync(["herdr-app", "ls"]).stdout.toString()).spaces;
    const space = spaces.find(s => s.tabs.some(tab => tab.terminals.some(t => t.terminal === to)));
    if (!space || it.group && slug(space.name) !== it.group) throw Error(words.sessionSpace(to));
    const reply = ["bun", import.meta.path, "reply", group, line, nth, to].map(x => Bun.$.escape(x)).join(" ");
    const message = lang === "zh"
      ? `用户询问「${it.title}」：${note}。请只回答问题，不执行任务或改变事项状态。用 ${reply} "<一句话答复>" 写回本事项。`
      : `Question about “${it.title}”: ${note}. Answer only, without executing work or changing task state. Record your answer with ${reply} "<answer>".`;
    await sendToAgent(to, message, words);
    sent = true;
  }
  const before = await readFile(path, "utf8");
  locate(before);
  const meta = ymd(new Date()) + protocol[lang].comma + to;
  const entry = promptLine(lang, question ? "question" : "reply", meta, note);
  const next = addPromptLine(before, line, Number(nth), entry);
  if (await readFile(path, "utf8") !== before) throw Error(words.fileBusy);
  await writeFile(path, next);
} catch (err) {
  console.error(sent ? words.mapSentNoLog(to) : err.message);
  process.exitCode = sent ? 2 : 1;
}
