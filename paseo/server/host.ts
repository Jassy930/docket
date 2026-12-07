import { execCommand, type PluginHandlerContext } from "@getpaseo/plugin/server";

export const supportsDocketTools = (provider: string) =>
  ["claude", "codex", "antigravity"].includes(provider.split("/")[0]);

export async function reportTool(provider: string, managed: boolean, owner: () => string | Promise<string | null>) {
  if (managed && supportsDocketTools(provider)) return "docket_report";
  const id = await owner();
  return id && `send_agent_prompt (agentId=${id}, activeTurnBehavior=queue)`;
}

export function createHost({ agents, providers, workspaces }: PluginHandlerContext["paseo"]) {
  async function session(id: string) {
    if (/^t[0-9a-z]+$/.test(id)) return null;
    try {
      const snapshot = await agents.ref(id).refresh();
      return snapshot && !snapshot.agent.archivedAt ? snapshot.agent : null;
    } catch {
      return null;
    }
  }

  async function state(id: string) {
    const agent = await session(id);
    if (!agent) return null;
    return agent.pendingPermissions.length ? "blocked" : agent.activeTurn ? "working" : "idle";
  }

  async function first(labels: Record<string, string>) {
    const result = await agents.list({ filter: { labels, includeBackground: true, includeArchived: false } });
    return result.entries[0]?.agent ?? null;
  }
  const leader = (project: string) => first({ "todo.role": "lead", "todo.project": project });

  return {
    session, state, leader,
    async owner(project: string) {
      return (await leader(project) ?? await first({ "todo.role": "hub" }))?.id ?? null;
    },
    async send(id: string, text: string) {
      const status = await state(id);
      if (!status) throw new Error(`会话已结束或不可用（${id}）`);
      if (status === "blocked") throw new Error(`会话正在等待授权（${id}）`);
      await agents.ref(id).send(text, { activeTurnBehavior: "queue" });
    },
    async appoint(id: string, project: string, guide: string) {
      if (await state(id) !== "idle") throw new Error("请在会话空闲时任命 leader");
      const current = await leader(project);
      if (current && current.id !== id) throw new Error(`项目已有 leader（${current.id}），请先交接角色`);
      // Paseo 0.19.1 的 SDK 没有 setLabels。CLI 合并标签，保留会话原有标签。
      await execCommand(process.env.PASEO_CLI || "paseo", ["agent", "update", id,
        "--label", "todo.role=lead", "--label", `todo.project=${project}`]);
      await agents.ref(id).reload();
      await agents.ref(id).send(guide, { activeTurnBehavior: "queue" });
    },
    async spawn(workspaceId: string, cwd: string, provider: string, project: string, title: string, prompt: string) {
      let selection = provider;
      if (!provider.includes("/")) {
        const { models, error } = await providers.listModels(provider, { cwd });
        const model = models?.find(m => m.isDefault) ?? models?.[0];
        if (error || !model) throw new Error(error || `未找到 ${provider} 的可用模型`);
        selection = `${provider}/${model.id}`;
      }
      const worker = await workspaces.ref(workspaceId).agents.create({
        config: { provider: selection }, title, prompt, labels: { "todo.managed": "1", "todo.project": project },
      });
      return worker.id;
    },
  };
}

export type Host = ReturnType<typeof createHost>;
