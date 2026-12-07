import { readdir, readFile, watch } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { RpcInput, SubscriptionEvent } from "@getpaseo/plugin";
import type { PluginSubscriptionContext } from "@getpaseo/plugin/server";
import type { Item, itemsChanged, listItems } from "../shared/items";
import { resolveDataHome, expandHome, parseFile, projectFile, keyOf, dueLabel, isDue,
  threadEntry, threadHeading, ymd } from "./generated/parser.js";

async function readConfig() {
  const path = join(resolveDataHome(), "config.json");
  try {
    const config = JSON.parse(await readFile(path, "utf8"));
    if (config === null || typeof config !== "object" || Array.isArray(config))
      throw new Error("配置应为 JSON 对象");
    if ("todoFile" in config) throw new Error("旧版 todoFile 配置需要迁移到 todoDir");
    const dir = config.todoDir ?? "todo";
    if (typeof dir !== "string" || !dir.trim()) throw new Error("todoDir 应为非空路径");
    return { dir: resolve(dirname(path), expandHome(dir)), lang: config.lang === "en" ? "en" : "zh" };
  } catch (error) {
    throw new Error(`无法读取事项配置 ${path}（${error instanceof Error ? error.message : error}）`);
  }
}

export function displayItem(item: ReturnType<typeof parseFile>[number], today: string, lang: string): Item {
  const { title, done, indent, detail, prompt, thread, comments, flags, tags, due, agent } = item;
  const date = due ? dueLabel(due, today, lang) : null;
  return {
    key: keyOf(item), title, done, indent, detail, flags, tags, due, agent,
    dueText: date?.text ?? null,
    dueLevel: (date?.level ?? null) as Item["dueLevel"],
    isDue: isDue(item, today),
    pendingComments: comments.filter((comment: { done: boolean }) => !comment.done).length,
    // 对话行已经单独显示，引用区只保留原文中的指令。
    prompt: prompt.split("\n").filter(line => !threadEntry(line)).join("\n"),
    thread: thread.map((entry: NonNullable<ReturnType<typeof threadEntry>>) => {
      const { kind, meta } = threadHeading(entry, lang);
      return { heading: `${kind} · ${meta}`, text: entry.text };
    }),
  };
}

export async function readItemFiles(project?: string) {
  const { dir, lang } = await readConfig();
  const today = ymd(new Date());
  try {
    const files = (await readdir(dir, { withFileTypes: true }))
      .filter(entry => entry.isFile() && entry.name.endsWith(".md"))
      .map(entry => entry.name)
      .sort();
    const current = project ? files.indexOf(projectFile(project)) : -1;
    if (current > 0) files.unshift(...files.splice(current, 1));
    const groups = await Promise.all(files.map(async file => {
      const text = await readFile(join(dir, file), "utf8");
      return { file, items: parseFile(file, text) };
    }));
    return { groups, today, lang };
  } catch (error) {
    throw new Error(`无法读取事项目录 ${dir}（${error instanceof Error ? error.message : error}）`);
  }
}

export async function readGroups({ project }: RpcInput<typeof listItems> = {}) {
  const { groups, today, lang } = await readItemFiles(project);
  return groups.map(({ file, items }) => ({ file, items: items.map(item => displayItem(item, today, lang)) }));
}

export async function watchItems(_: unknown, { push, signal }: PluginSubscriptionContext<SubscriptionEvent<typeof itemsChanged>>) {
  const { dir } = await readConfig();
  while (!signal.aborted) {
    // 工作区可能一直打开。服务端跨过午夜时也要更新相对日期。
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    const cycle = new AbortController();
    const stop = () => cycle.abort();
    const midnight = setTimeout(stop, next.getTime() - Date.now());
    signal.addEventListener("abort", stop, { once: true });
    try {
      await push("changed");
      for await (const { filename } of watch(dir, { signal: cycle.signal })) {
        if (!filename || filename.endsWith(".md")) await push("changed");
      }
    } catch (error) {
      if (!cycle.signal.aborted) throw error;
    } finally {
      clearTimeout(midnight);
      signal.removeEventListener("abort", stop);
    }
  }
}
