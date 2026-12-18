import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { acceptProject, actOnItem } from "../shared/items";
import { reportTool, type createHost } from "./host";
import { acceptMany, answerDecision, dispatchTask, findItem, loadConfig, parseFile, ui, wakeMessages, writeItem, ymd } from "./generated/core.js";

const wake = (config: ReturnType<typeof loadConfig>) =>
  wakeMessages(config.lang, config.lang === "zh" ? "Docket 负责会话说明" : "Docket leader guide", "docket_comment_done");

export async function runAction(config: ReturnType<typeof loadConfig>, host: ReturnType<typeof createHost>,
  input: RpcInput<typeof actOnItem>, date = ymd(new Date())): Promise<RpcOutput<typeof actOnItem>> {
  const { dir, file, line, nth, action } = input;
  if (dir !== config.todoDir) throw new Error("事项目录已切换，请刷新后再操作");
  const note = input.note?.trim().replace(/\s*\n\s*/g, " ") ?? "";
  if (!note && (action === "reject" || action === "comment" || action === "decide")) throw new Error("请输入内容");
  let it;
  if (action === "decide") {
    const items = parseFile(file, await readFile(join(dir, file), "utf8"));
    it = findItem(items, line, nth, null, config.lang);
    await answerDecision(config, it, note, date);
  } else {
    ({ it } = await writeItem(config, { file, line, nth }, action, note, date));
  }

  if (action === "toggle") return { written: true, notification: { reason: "勾选无需通知" } };
  const project = file.slice(0, -3);
  const messages = wake(config);
  try {
    let text: string;
    switch (action) {
      case "confirm": text = messages.confirm(it.title); break;
      case "accept": text = messages.accept(it.title); break;
      case "decide": text = messages.decision(it.title, note); break;
      case "comment": text = messages.comment(it.title, note, date, "", nth, project); break;
      case "reject": {
        const worker = it.agent ? await host.session(it.agent) : null;
        if (worker && !worker.pendingPermissions.length) {
          const managed = worker.labels?.["todo.managed"] === "1" && worker.labels["todo.project"] === project;
          const tool = await reportTool(worker.provider, managed, () => host.owner(project));
          await host.send(it.agent, dispatchTask(config.lang, it, it.agent, null, null, tool));
          return { written: true, notification: { to: it.agent, role: "original" } };
        }
        const words = config.lang === "zh" ? ui.zh : ui.en;
        text = messages.reject(it.title, note, worker ? words.originalBlocked(it.agent) : words.originalEnded);
        break;
      }
    }
    const to = await host.owner(project);
    if (!to) throw new Error("未找到项目负责人或总负责人");
    await host.send(to, text);
    return { written: true, notification: { to, role: "owner" } };
  } catch (error) {
    return { written: true, notification: { reason: error instanceof Error ? error.message : String(error) } };
  }
}

// 一次改写项目文件，只勾快照里仍待验收的事项，再给项目负责会话发一条汇总消息。
export async function acceptItems(config: ReturnType<typeof loadConfig>, host: ReturnType<typeof createHost>,
  { dir, file, keys }: RpcInput<typeof acceptProject>, date = ymd(new Date())): Promise<RpcOutput<typeof acceptProject>> {
  if (dir !== config.todoDir) throw new Error("事项目录已切换，请刷新后再操作");
  const path = join(dir, file);
  let titles: string[] = [];
  for (let i = 0; ; i++) {
    if (i === 3) throw new Error("事项文件一直在被改，本次没有写入，请稍后重试");
    const cur = await readFile(path, "utf8");
    const next = acceptMany(cur, file, keys, date);
    titles = next.titles;
    if (!titles.length) return { accepted: [], notification: { reason: "没有仍待验收的事项" } };
    if (await readFile(path, "utf8") !== cur) continue;
    await writeFile(path, next.text);
    break;
  }
  try {
    const to = await host.owner(file.slice(0, -3));
    if (!to) throw new Error("未找到项目负责人或总负责人");
    await host.send(to, wake(config).acceptMany(titles));
    return { accepted: titles, notification: { to, role: "owner" } };
  } catch (error) {
    return { accepted: titles, notification: { reason: error instanceof Error ? error.message : String(error) } };
  }
}
