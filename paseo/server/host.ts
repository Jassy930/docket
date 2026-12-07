import type { PluginHandlerContext } from "@getpaseo/plugin/server";

export function createHost({ agents }: PluginHandlerContext["paseo"]) {
  async function state(id: string) {
    if (/^t[0-9a-z]+$/.test(id)) return null;
    try {
      const snapshot = await agents.ref(id).refresh();
      if (!snapshot || snapshot.agent.archivedAt) return null;
      const { pendingPermissions, activeTurn } = snapshot.agent;
      return pendingPermissions.length ? "blocked" : activeTurn ? "working" : "idle";
    } catch {
      return null;
    }
  }

  async function first(labels: Record<string, string>) {
    // 〔待验〕本机没有已归档的角色会话样本，显式排除归档。
    const result = await agents.list({ filter: { labels, includeBackground: true, includeArchived: false } });
    return result.entries.find(({ agent }) => !agent.archivedAt)?.agent.id ?? null;
  }

  return {
    state,
    async owner(project: string) {
      return await first({ "todo.role": "lead", "todo.project": project }) ?? await first({ "todo.role": "hub" });
    },
    async send(id: string, text: string) {
      const status = await state(id);
      if (!status) throw new Error(`会话已结束或不可用（${id}）`);
      if (status === "blocked") throw new Error(`会话正在等待授权（${id}）`);
      // 〔待验〕真实忙碌会话的出队时序。
      await agents.ref(id).send(text, { activeTurnBehavior: "queue" });
    },
  };
}
