import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { PluginNotifications } from "@getpaseo/plugin/server";
import { archive, dueLabel, isDue, keyOf, kinds, loadConfig, localTag, neededIds, readJson, threadEntry, ui } from "./generated/core.js";
import { readItemFiles } from "./items";
import { serial } from "./actions";

type Config = ReturnType<typeof loadConfig>;
type Snapshot = Awaited<ReturnType<typeof readItemFiles>>;
type Item = Snapshot["groups"][number]["items"][number];
type DirectoryState = { date: string; sent: string[]; replies: string[]; archivedOn?: string };

const needsAttention = (item: Item, today: string) => isDue(item, today) || (!item.done && item.flags.length > 0);

// 和面板写入共用按文件的队列；在队内复核源文本未变，再追加月档、改写源文件。
export async function archiveFiles({ todoDir }: Config, { groups, lang, today }: Snapshot) {
  const words = lang === "zh" ? ui.zh : ui.en;
  const needed = neededIds(groups.flatMap(group => group.items));
  for (const { file, text } of groups) {
    const result = archive(text, today, 3, needed);
    if (result.text === text) continue;
    const source = join(todoDir, file);
    await serial(source, async () => {
      if (readFileSync(source, "utf8") !== text) return;
      for (const [month, block] of Object.entries(result.moved)) {
        const dir = join(todoDir, "archive", file.slice(0, -3));
        mkdirSync(dir, { recursive: true });
        const dest = join(dir, month + ".md");
        const header = existsSync(dest) ? "" : `# ${words.archive} ${month}\n\n`;
        appendFileSync(dest, header + block);
      }
      writeFileSync(source, result.text);
    });
  }
}

function itemReplies(item: Item, key: string) {
  const thread: NonNullable<ReturnType<typeof threadEntry>>[] = item.thread;
  return thread.filter(entry => entry.kind === kinds.reply).map(entry => ({
    id: JSON.stringify([key, entry.meta, entry.text]), text: entry.text,
  }));
}

export async function runMaintenance(config: Config, notifications: PluginNotifications, archiveEnabled: () => Promise<boolean>) {
  const snapshot = await readItemFiles(config);
  const { today, groups, lang } = snapshot;
  const words = lang === "zh" ? ui.zh : ui.en;
  const entries = groups.flatMap(group => group.items).map(item => {
    const key = keyOf(item);
    return { item, key, replies: itemReplies(item, key) };
  });
  const visibleReplies = new Set(entries.flatMap(entry => entry.replies.map(reply => reply.id)));
  const path = join(process.env.PASEO_HOME || join(homedir(), ".paseo"), "plugin-data", "docket", "reminders.json");
  const states: Record<string, DirectoryState> = readJson(path) ?? {};
  let saved = JSON.stringify(states);
  // 第一次接管目录只记下历史回复，以后即使跨日也只通知新回复。
  const state = states[config.todoDir] ??= { date: today, sent: [], replies: [...visibleReplies] };
  const sent = new Set(state.date === today ? state.sent : []);
  const seen = new Set(state.replies.filter(id => visibleReplies.has(id)));
  function save() {
    state.date = today;
    state.sent = [...sent];
    state.replies = [...seen];
    const json = JSON.stringify(states);
    if (json === saved) return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path + ".tmp", json);
    renameSync(path + ".tmp", path);
    saved = json;
  }

  save();
  for (const { item, key, replies } of entries) {
    const fresh = replies.filter(reply => !seen.has(reply.id));
    const notify = !sent.has(key) && (needsAttention(item, today) || fresh.length > 0);
    if (notify) {
      const due = isDue(item, today);
      const body = [
        ...(due ? [dueLabel(item.due, today, lang).text] : []),
        ...(!item.done ? item.flags.map((flag: string) => "#" + localTag(flag, lang)) : []),
        ...fresh.map(reply => reply.text),
      ].join("\n");
      const result = await notifications.send({
        title: fresh.length ? words.replyNotice(item.title) : words.notice(due, item.title),
        body, open: { type: "screen", screenId: "items" },
      });
      if (result.status === "rate_limited") {
        // 先保留尚未发出的回复及其源事项，下轮从这里续发再归档。
        save();
        return;
      }
      sent.add(key);
    }
    for (const reply of fresh) seen.add(reply.id);
    if (notify) save();
  }
  save();
  if (state.archivedOn !== today && await archiveEnabled()) {
    await archiveFiles(config, snapshot);
    state.archivedOn = today;
    save();
  }
}
