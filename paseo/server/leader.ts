import { defineAgentTool, type AgentToolResult, type PluginServerContext } from "@getpaseo/plugin/server";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { appointLeader, listProjectKeys } from "../shared/leader";
import { assignAgent, attachImage, checkDispatch, dispatchTask, findItem, leaderEn, leaderZh, listFiles, loadConfig,
  loadItems, resolveComment, roleValues, ui, writeItem, ymd } from "./generated/core.js";
import { createHost, reportTool, supportsDocketTools, type Host } from "./host";
import { serial } from "./actions";

type Config = ReturnType<typeof loadConfig>;
type Labels = Readonly<Record<string, string>>;
const selection = z.object({ project: z.string().min(1), line: z.string().min(1), nth: z.number().int().nonnegative().default(0) });
const dispatchInput = selection.extend({ provider: z.string().min(1).optional(), to: z.string().min(1).optional() });
const projectKeys = (config: Config) => listFiles(config).filter(file => file !== "_inbox.md").map(file => file.slice(0, -3));

function guide(config: Config, project: string) {
  const values: Record<string, string> = { ...roleValues(config, ""), PROJECT: project };
  return (config.lang === "zh" ? leaderZh : leaderEn).replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key]);
}

function checkProject(labels: Labels, project: string) {
  if (labels["todo.role"] !== "hub" && labels["todo.project"] !== project) throw new Error("请选择当前 leader 负责的项目");
}

function failure(error: unknown): AgentToolResult {
  const exitCode = error instanceof Error && "exitCode" in error ? error.exitCode : 1;
  const message = error instanceof Error ? error.message : String(error);
  return { isError: true, text: JSON.stringify({ exitCode, message }), structuredContent: { exitCode, message } };
}

// 派发写回和附图登记对事项文件的读改写走按文件的队列；派发、发消息在队列外。
type Selected = ReturnType<typeof findItem>;
export const recordAgent = (config: Config, item: Selected, line: string, id: string): Promise<boolean> =>
  serial(join(config.todoDir, item.file), () => assignAgent(config, item, line, id));
export const recordImage = (config: Config, item: Selected, path: string, caption: string | undefined, source: string) =>
  serial(join(config.todoDir, item.file), () => attachImage(config, item, path, caption, source));

async function dispatch(config: Config, host: Host, caller: string, labels: Labels, input: z.infer<typeof dispatchInput>) {
  const { project, line, nth, to, provider } = input;
  checkProject(labels, project);
  if (provider && to) throw new Error("provider 与 to 只能选一个");
  const items = loadItems(config);
  const item = findItem(items, line, nth, project, config.lang);
  checkDispatch(items, item, config.lang);
  if (item.agent && item.agent !== to && await host.state(item.agent)) {
    const words = config.lang === "zh" ? ui.zh : ui.en;
    throw Object.assign(new Error(words.assigned(item.agent)), { exitCode: 2 });
  }
  const lead = labels["todo.role"] === "hub" ? await host.leader(project) : await host.session(caller);
  if (!lead?.workspaceId) throw new Error("请先在项目工作区任命 leader");
  const target = to ? await host.session(to) : null;
  if (to && !target) throw new Error("目标会话已结束或不可用");
  const selectedProvider = target?.provider ?? provider ?? config.policy.defaultAgent;
  const managed = !target || (target.labels?.["todo.managed"] === "1" && target.labels["todo.project"] === project);
  const tool = await reportTool(selectedProvider, managed, () => lead.id);
  const prompt = dispatchTask(config.lang, item, to, null, null, tool);
  let id: string;
  if (to) {
    await host.send(to, prompt);
    id = to;
  } else {
    id = await host.spawn(lead.workspaceId, lead.cwd, selectedProvider, project, item.title, prompt);
  }
  // 会话已经收到任务；写回失败时必须保留 ID，避免再次新建执行者。
  let wrote = false;
  let warning: string | undefined;
  try {
    wrote = await recordAgent(config, item, line, id);
    if (!wrote) warning = "事项行已变化，请核对并补记 agent ID";
  } catch (error) {
    warning = String(error);
  }
  return { agent: id, wrote, warning };
}

export function registerLeader(server: PluginServerContext, config: () => Promise<Config>) {
  server.handle(listProjectKeys, async () => projectKeys(await config()));
  server.handle(appointLeader, async ({ agentId, project }, { paseo }) => {
    const current = await config();
    if (!projectKeys(current).includes(project)) throw new Error("项目不存在，请刷新后重选");
    await createHost(paseo).appoint(agentId, project, guide(current, project));
    return { project };
  });

  const dispatching = new Set<string>();
  server.addHook("agent.open.before", async ({ request }) => {
    const labels = request.labels;
    const project = labels["todo.project"];
    const hub = labels["todo.role"] === "hub";
    const lead = hub || (labels["todo.role"] === "lead" && !!project);
    const managed = labels["todo.managed"] === "1" && !!project;
    if (request.purpose === "history" || (!lead && !managed)) return;
    const tools = [...request.tools];
    const supported = supportsDocketTools(request.provider);
    if (lead && supported) {
      tools.push(defineAgentTool({
        name: "docket_dispatch", description: "Dispatch an approved item. Supply its exact line and project. Use provider or continue a session with to.",
        input: dispatchInput,
        async execute(input, { paseo, agent }) {
          const key = JSON.stringify([input.project, input.line, input.nth]);
          if (dispatching.has(key)) return failure(Object.assign(new Error("事项正在派发"), { exitCode: 2 }));
          dispatching.add(key);
          try {
            const result = await dispatch(await config(), createHost(paseo), agent.id, labels, input);
            return { text: JSON.stringify(result), structuredContent: result };
          } catch (error) { return failure(error); }
          finally { dispatching.delete(key); }
        },
      }), defineAgentTool({
        name: "docket_comment_done", description: "Resolve the pending comments on this exact item line and record a reply.",
        input: selection.extend({ reply: z.string().trim().min(1) }),
        async execute({ project, line, nth, reply }) {
          try {
            checkProject(labels, project);
            const current = await config();
            const item = findItem(loadItems(current), line, nth, project, current.lang);
            const result = await serial(join(current.todoDir, item.file), () => resolveComment(current, item, reply, ymd(new Date())));
            return { text: JSON.stringify(result), structuredContent: result };
          } catch (error) { return failure(error); }
        },
      }), defineAgentTool({
        name: "docket_status",
        description: "Rewrite the item's status (one to three sentences at the top of its detail, in place). Add report when you are reporting to the user, to append a dated report line.",
        input: selection.extend({ status: z.string().trim().min(1), report: z.string().trim().min(1).optional() }),
        async execute({ project, line, nth, status, report }) {
          try {
            checkProject(labels, project);
            const current = await config();
            const item = findItem(loadItems(current), line, nth, project, current.lang);
            const { date } = await serial(join(current.todoDir, item.file), () => writeItem(current, item, "status", { status, report }, ymd(new Date())));
            return { text: `已更新「${item.title}」的现状（${date}）${report ? "并追加汇报" : ""}` };
          } catch (error) { return failure(error); }
        },
      }));
    }
    if (managed && supported) {
      tools.push(defineAgentTool({
        name: "docket_report", description: "Send the worker's outcome, blocker or decision request to the current project owner. Optionally attach a daemon-local image to an exact item line.",
        input: z.object({
          message: z.string().trim().min(1),
          image: z.object({
            path: z.string().refine(isAbsolute, "请使用宿主上的图片绝对路径"),
            line: selection.shape.line, nth: selection.shape.nth, caption: z.string().optional(),
          }).optional(),
        }),
        async execute({ message, image }, { paseo, agent }) {
          const host = createHost(paseo);
          const owner = await host.owner(project);
          if (!owner) throw new Error("未找到项目负责人或总负责人");
          if (image) {
            const current = await config();
            const item = findItem(loadItems(current), image.line, image.nth, project, current.lang);
            await recordImage(current, item, image.path, image.caption, agent.id);
          }
          await host.send(owner, `[docket 汇报 from ${agent.id}] ${message}`);
          return { text: `已汇报给 ${owner}` };
        },
      }));
    }
    return { ...request, tools, appendSystemPrompt: lead
      ? [...(request.appendSystemPrompt ?? []), guide(await config(), hub ? "Docket hub" : project)]
      : request.appendSystemPrompt };
  });
}
