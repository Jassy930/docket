import { readFile, watch } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { extname, join } from "node:path";
import type { RpcInput, SubscriptionEvent } from "@getpaseo/plugin";
import type { PluginSubscriptionContext } from "@getpaseo/plugin/server";
import type { Item, itemsChanged, listItems, readImage } from "../shared/items";
import { loadConfig, listFiles, parseFile, projectFile, keyOf, dueLabel, isDue, itemViews, ui, acceptSnapshot,
  attachmentFields, findItem, resolveAttachmentDir, threadEntry, threadHeading, ymd, summary, timeline } from "./generated/core.js";

type ParsedItem = ReturnType<typeof parseFile>[number];

function images(item: ParsedItem): Item["attachments"] {
  // Herdr 还支持相对资源路径；Paseo 只读取附件目录的直接子文件。
  return item.attachments.filter(({ path }: { path: string }) => !/[\\/]|\.\./.test(path));
}

export async function readItemImage(config: ReturnType<typeof loadConfig>, { file, line, nth, name }: RpcInput<typeof readImage>) {
  const items = parseFile(file, await readFile(join(config.todoDir, file), "utf8"));
  const item = findItem(items, line, nth, null, config.lang);
  const image = images(item).find(image => image.path === name);
  if (!image) throw new Error("此事项没有这张附图");
  const bytes = await readFile(join(resolveAttachmentDir(config.dataHome), image.path));
  const ext = extname(image.path).slice(1).toLowerCase();
  const mime = ext === "svg" ? "svg+xml" : ext === "jpg" ? "jpeg" : ext;
  return `data:image/${mime};base64,${bytes.toString("base64")}`;
}

type Entry = NonNullable<ReturnType<typeof threadEntry>>;
function heading(entry: Entry, lang: string) {
  const { kind, meta } = threadHeading(entry, lang);
  return { heading: `${kind} · ${meta}`, text: entry.text };
}

export function displayItem(item: ParsedItem, today: string, lang: string): Item {
  const { title, done, indent, detail, prompt, thread, comments, flags, tags, due, agent } = item;
  const date = due ? dueLabel(due, today, lang) : null;
  const attachments = images(item);
  const { rest, ...status } = summary(item);
  return {
    key: keyOf(item), file: item.file, attachments, line: item.line, nth: item.nth, title, done, indent, detail, flags, tags, due, agent,
    status, rest,
    history: timeline(item, today).flatMap((row: { entry?: Entry; attachment?: Item["attachments"][number] }): Item["history"] => row.entry
      ? [heading(row.entry, lang)]
      : attachments.includes(row.attachment!) ? [{ image: attachments.indexOf(row.attachment!) }] : []),
    dueText: date?.text ?? null,
    dueLevel: (date?.level ?? null) as Item["dueLevel"],
    isDue: isDue(item, today),
    pendingComments: comments.filter((comment: { done: boolean }) => !comment.done).length,
    // 对话行已经单独显示，引用区只保留原文中的指令。
    prompt: prompt.split("\n").filter(line => !threadEntry(line) && !attachmentFields(line)).join("\n"),
    thread: thread.map((entry: Entry) => heading(entry, lang)),
  };
}

export async function readItemFiles(config: ReturnType<typeof loadConfig>, project?: string) {
  const { todoDir: dir, lang } = config;
  const today = ymd(new Date());
  try {
    const files = listFiles(config);
    const current = project ? files.indexOf(projectFile(project)) : -1;
    if (current > 0) files.unshift(...files.splice(current, 1));
    const groups = await Promise.all(files.map(async file => {
      const text = await readFile(join(dir, file), "utf8");
      return { file, text, items: parseFile(file, text) };
    }));
    return { groups, today, lang };
  } catch (error) {
    throw new Error(`无法读取事项目录 ${dir}（${error instanceof Error ? error.message : error}）`);
  }
}

export async function readGroups(config: ReturnType<typeof loadConfig>, { project }: RpcInput<typeof listItems>) {
  const { groups, today, lang } = await readItemFiles(config, project);
  const items = groups.flatMap(group => group.items);
  const words = lang === "zh" ? ui.zh : ui.en;
  const views = itemViews(items, today);
  const byFile = views.project.map((p: { file: string; open: number[]; done: number[] }) => ({ ...p, accept: acceptSnapshot(groups.find(g => g.file === p.file)!.items) }));
  return { dir: config.todoDir, fileCount: groups.length, tabs: words.tabs, doneLabel: words.done,
    views: { ...views, project: byFile }, items: items.map(item => displayItem(item, today, lang)) };
}

export async function watchItems(dir: string, { push, signal }: PluginSubscriptionContext<SubscriptionEvent<typeof itemsChanged>>) {
  let failures = 0;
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
        failures = 0;
        if (!filename || filename.endsWith(".md")) await push("changed");
      }
    } catch {
      // 客户端订阅出错后不会自动重订，抛出就永久停止刷新；目录暂时不存在等错误改为退避后重开监听。
      // 每次重开都会推送一次，客户端重读时仍能看到读取错误。
      if (!cycle.signal.aborted) await sleep(Math.min(60_000, 1000 * 2 ** ++failures), undefined, { signal }).catch(() => {});
    } finally {
      clearTimeout(midnight);
      signal.removeEventListener("abort", stop);
    }
  }
}
