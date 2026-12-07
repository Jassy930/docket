import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { actOnItem } from "../shared/items";
import { reportTool, type createHost } from "./host";
import { answerDecision, dispatchTask, findItem, loadConfig, parseFile, threadEntry, ui, wakeMessages, writeItem, ymd } from "./generated/core.js";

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
  const messages = wakeMessages(config.lang, config.lang === "zh" ? "Docket 负责会话说明" : "Docket leader guide", "docket_comment_done");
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
          // 打回会新增一行意见。原来只有详情的事项仍要把任务正文发回去。
          const hasInstruction = it.prompt.split("\n").some((line: string) => !threadEntry(line));
          const prompt = hasInstruction ? it.prompt : [it.detail, it.prompt].filter(Boolean).join("\n");
          const managed = worker.labels?.["todo.managed"] === "1" && worker.labels["todo.project"] === project;
          const tool = await reportTool(worker.provider, managed, () => host.owner(project));
          await host.send(it.agent, dispatchTask(config.lang, { ...it, prompt }, it.agent, null, null, tool));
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
