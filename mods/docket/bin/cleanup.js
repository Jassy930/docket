#!/usr/bin/env bun
// bun bin/cleanup.js [--dry-run]
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readConfig, loadItems } from "./config.js";
import { parse, ymd } from "../todo.js";

function decision(space, t, items, archived, today, hubSpace) {
  if (t.error) return { skip: t.error };
  if (t.labels?.["todo.managed"] !== "1") return { skip: "未带 todo.managed=1" };
  const role = t.labels["todo.role"];
  if (role === "lead" || role === "liaison" || role === "hub") return { skip: `todo.role=${role}` };
  if (space === hubSpace) return { skip: `位于 ${hubSpace}` };
  const status = t.status?.state ?? t.status;
  if (t.state !== "live" || !["done", "idle"].includes(status))
    return { skip: `hc 状态为 ${status ?? "未知"}（${t.state}）` };

  const refs = items.filter((it) => it.agent === t.address);
  const past = archived.get(t.address) ?? [];
  const open = [...refs, ...past].find((it) => !it.done);
  if (open) return { skip: `未完成：${open.title}` };
  if (!refs.length) return past.length ? { ready: "事项已归档" } : { skip: "找不到引用事项" };
  let latest = "";
  for (const it of refs) {
    if (!it.doneAt || ymd(new Date(`${it.doneAt}T00:00:00`)) !== it.doneAt)
      return { skip: `缺少有效完成日期：${it.title}` };
    if (it.doneAt >= today) return { skip: `完成日期 ${it.doneAt} 未早于今天：${it.title}` };
    if (it.doneAt > latest) latest = it.doneAt;
  }
  return { ready: `关联事项均已完成，最晚完成日期 ${latest}` };
}

export function assessTab(space, sessions, items, archived, today, hubSpace) {
  const terminals = sessions.map((t) => ({ address: t.address, ...decision(space, t, items, archived, today, hubSpace) }));
  return { eligible: terminals.length > 0 && terminals.every((t) => t.ready), terminals };
}

function run(command, ...args) {
  return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function archivedAgents(dir) {
  const archived = [];
  for (const entry of existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }) : []) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    for (const it of parse(readFileSync(join(entry.parentPath, entry.name), "utf8"))) {
      if (it.agent) archived.push({ agent: it.agent, done: it.done, title: it.title });
    }
  }
  return Map.groupBy(archived, (it) => it.agent);
}

function cleanup(report) {
  const config = readConfig();
  const items = loadItems(config);
  const archived = archivedAgents(join(config.todoDir, "archive"));
  const list = JSON.parse(run("hc", "ls", "--label", "todo.managed=1", "--json"));
  const managed = new Set(list.terminals.map((t) => t.address));
  report.unmatched = [...managed].filter((a) => !archived.has(a) && !items.some((it) => it.agent === a));
  const spaces = JSON.parse(run("herdr-app", "ls")).spaces;
  const inTab = new Set();
  const unmanaged = [];
  for (const space of spaces) {
    for (const tab of space.tabs) {
      // 关闭 tab 也会影响挂在分屏终端下面的子会话。
      const addresses = [...new Set(tab.terminals.flatMap((t) => [t.terminal, ...(t.sub_agents ?? [])]))];
      for (const a of addresses) inTab.add(a);
      if (!addresses.some((a) => managed.has(a))) {
        unmanaged.push(...addresses);
        continue;
      }
      const sessions = addresses.map((address) => {
        if (!managed.has(address)) return { address };
        try { return { ...JSON.parse(run("hc", "get", address, "--json")), address }; }
        catch (e) { return { address, error: `无法读取 hc 状态：${e.message.trim()}` }; }
      });
      const { eligible, terminals } = assessTab(space.name, sessions, items, archived, report.date, config.hubSpace);
      const entry = { tab: tab.id, space: space.name, terminals };
      if (!eligible) report.skipped.push(entry);
      else if (report.dryRun) report.wouldClose.push(entry);
      else {
        try {
          if (!tab.id) throw Error("缺少 tab ID");
          run("herdr-app", "do", "tab.close", JSON.stringify({ id: tab.id, confirmed: true }));
          report.closed.push(entry);
        } catch (e) {
          report.skipped.push({ ...entry, reason: e.message.trim() });
          process.exitCode = 1;
        }
      }
    }
  }
  if (unmanaged.length) report.skipped.push({ reason: "未带 todo.managed=1", terminals: unmanaged });
  const detached = [...managed].filter((a) => !inTab.has(a));
  if (detached.length) report.skipped.push({ reason: "没有对应的 tab", terminals: detached });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const report = { date: ymd(new Date()), dryRun: args.includes("--dry-run"), closed: [], wouldClose: [], skipped: [], unmatched: [] };
  try {
    if (args.some((a) => a !== "--dry-run")) throw Error("用法：bun bin/cleanup.js [--dry-run]");
    cleanup(report);
  } catch (e) {
    report.error = e.message.trim();
    process.exitCode = 1;
  }
  console.log(JSON.stringify(report));
}
