#!/usr/bin/env bun
// 恢复只打开原对话，不走派发，也不把事项内容当作首条消息。
import { readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { $ } from "bun";
import { assignAgent } from "./actions.js";
import { findItem, readConfig } from "./config.js";
import { foregroundApp, getAgent, getTerminal, wake } from "./lead.js";
import { parseFile, projectFile, slug } from "../todo.js";
import { ui } from "../i18n.js";

const [group, line, nth, from] = process.argv.slice(2);
const config = readConfig(), words = ui[config.lang];
const file = projectFile(group);

function locate() {
  const source = readFileSync(config.todoDir + "/" + file, "utf8");
  const item = findItem(parseFile(file, source), line, Number(nth), group, config.lang);
  if (!from || item.agent !== from) throw Error(words.mapBusy);
  return item;
}

async function live(...labels) {
  const args = labels.flatMap(label => ["--label", label]);
  return (await $`hc ls --json ${args}`.json()).terminals;
}

async function resume(old, id, item) {
  const labels = old.labels, session = labels["alma.session"], role = labels["todo.role"];
  const space = (await $`herdr-app ls`.json()).spaces.find(s => s.id === labels["herdr.space"]);
  if (!space || item.group && slug(space.name) !== item.group) throw Error(words.sessionSpace(from));
  async function checkRole(to) {
    if (!role) return;
    const other = (await live("herdr.space=" + space.id, "todo.role=" + role)).find(t => t.address !== to);
    if (other) throw Error(words.resumeConflict(other.address));
  }

  // 多个视图同时恢复或启动较慢时，只接回同一个终端。
  const same = await live("alma.session=" + session);
  const pending = await live("docket.resuming=" + id);
  const matches = [...new Set([...same, ...pending].map(t => t.address))];
  if (matches.length > 1) throw Error(words.resumeConflict(matches.join(", ")));
  let [to] = matches;
  await checkRole(to);
  if (to) {
    const info = getTerminal(to);
    if (info?.labels?.["herdr.space"] !== space.id) throw Error(words.sessionSpace(to));
    if (!foregroundApp(info) && !pending.length) {
      const pane = getAgent(to, info)?.sleeping;
      if (!pane?.asleep || pane.agent !== "codex" || pane.agent_session?.value !== id)
        throw Error(words.resumeUnverified(to));
      await wake(to, pane, words);
    }
  } else {
    if (old.state !== "finished" || !old.cwd) throw Error(words.resumeUnverified(from));
    const limit = config.policy.limits?.codex;
    if (limit != null) {
      const count = (await live()).filter(t => t.agent === "codex").length;
      if (count >= limit) throw Error(words.agentLimit("codex", count, limit));
    }
    const spec = { space: space.id, folder: old.cwd, name: labels.where?.split(" / ").slice(1).join(" / ") || item.title,
      argv: ["codex", "resume", "--no-daemon", id], focus: false };
    const result = await $`herdr-app do tab.new ${JSON.stringify(spec)}`.json();
    to = result.terminal;
    if (!to) throw Error(words.noTerminal(JSON.stringify(result)));
    await $`hc label ${to} docket.resuming=${id}`.quiet();
  }

  let current;
  const deadline = Date.now() + 30_000;
  for (;;) {
    const info = getTerminal(to), linked = info?.labels?.["alma.session"];
    if (info?.state !== "live" || info.labels?.["herdr.space"] !== space.id || linked && linked !== session || Date.now() >= deadline)
      throw Error(words.resumeUnverified(to));
    if (linked === session && foregroundApp(info) === "codex") {
      if (info.labels["todo.role"] && info.labels["todo.role"] !== role) throw Error(words.resumeConflict(to));
      current = info.labels;
      break;
    }
    await Bun.sleep(400);
  }

  await checkRole(to);
  locate();
  if (to !== from) {
    const keys = ["todo.role", "todo.folder", "todo.gen", "herdr.pinned", "todo.base_turn"];
    if (!item.done) keys.push("todo.managed");
    const added = keys.filter(k => labels[k] && !current[k]);
    const copy = added.map(k => k + "=" + (k === "todo.base_turn" ? "0" : labels[k]));
    if (current["docket.resuming"] === id) copy.push("docket.resuming=");
    if (copy.length) await $`hc label ${to} ${copy}`.quiet();
    try {
      if (!await assignAgent(config, item, line, to)) throw Error(words.assignWarning(to));
    } catch (err) {
      // 写回期间发生改绑时，只撤销本次新增且未被别人修改的标签。
      const now = getTerminal(to)?.labels;
      const undo = added.filter((k, i) => k + "=" + now?.[k] === copy[i]).map(k => k + "=");
      if (undo.length) await $`hc label ${to} ${undo}`.quiet();
      throw err;
    }
  }
  await $`herdr-app do agent.focus --terminal ${to}`.quiet();
  console.log(to);
}

try {
  const item = locate();
  const old = getTerminal(from);
  const id = /^codex:id:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.exec(old?.labels?.["alma.session"])?.[1];
  if (!id || old.address !== from) throw Error(words.resumeMissing(from));
  const lock = config.dataHome + "/resume-" + id + ".lock";
  // 宿主会在 200 秒后终止脚本，允许下次点击清理未释放的锁。
  if (Date.now() - statSync(lock, { throwIfNoEntry: false })?.mtimeMs > 210_000) unlinkSync(lock);
  try { writeFileSync(lock, "", { flag: "wx" }); }
  catch (err) { if (err.code === "EEXIST") throw Error(words.resumeConflict(from)); throw err; }
  try { await resume(old, id, item); }
  finally { unlinkSync(lock); }
} catch (err) {
  console.error(err.stderr?.toString().trim() || err.message);
  process.exitCode = 1;
}
