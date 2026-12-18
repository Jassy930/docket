import { defineRpc, defineSubscription, type RpcInput } from "@getpaseo/plugin";
import { z } from "zod";

const itemFile = z.string().regex(/^[^/\\]+\.md$/);

export const item = z.object({
  key: z.string(),
  file: z.string(),
  attachments: z.array(z.object({ path: z.string(), caption: z.string(), date: z.string(), source: z.string() })),
  line: z.string(),
  nth: z.number().int().nonnegative(),
  title: z.string(),
  done: z.boolean(),
  indent: z.number(),
  detail: z.string(),
  prompt: z.string(),
  thread: z.array(z.object({ heading: z.string(), text: z.string() })),
  // 现状；旧事项没有现状时 date 为 null，text 是详情第一行，rest 是其余详情。
  status: z.object({ date: z.string().nullable(), text: z.string() }),
  rest: z.string(),
  // 详细过程：对话和附图（attachments 的下标）按时间倒序。
  history: z.array(z.union([z.object({ heading: z.string(), text: z.string() }), z.object({ image: z.number() })])),
  pendingComments: z.number(),
  flags: z.array(z.string()),
  tags: z.array(z.string()),
  due: z.string().nullable(),
  dueText: z.string().nullable(),
  dueLevel: z.enum(["overdue", "today"]).nullable(),
  isDue: z.boolean(),
  agent: z.string().nullable(),
});

export type Item = z.infer<typeof item>;

// 批量验收的首击快照条目（todo.js 的 acceptSnapshot）。
export const snapshot = z.array(z.object({
  id: z.string().nullable(), owner: z.string().nullable(), title: z.string(),
  occurrence: z.number().int().nonnegative(), lines: z.array(z.string()),
}));
export type AcceptSnapshot = z.infer<typeof snapshot>;

// “全部通过”的确认态：绑定首击时的主机、事项目录、设置版本和文件。离开项目页、换了目录或设置、
// 分组消失或已无候选时作废（触屏切页不一定有移开事件）。
export type Armed = { host: string; dir: string; revision?: string; file: string; snapshot: AcceptSnapshot };
export function keepArmed(armed: Armed | null, now: {
  host: string; revision?: string; filter: string; data?: { dir: string; views: { project: { file: string; accept: unknown[] }[] } };
}) {
  return Boolean(armed && now.filter === "project" && now.data && armed.host === now.host && armed.dir === now.data.dir
    && armed.revision === now.revision && now.data.views.project.some(p => p.file === armed.file && p.accept.length > 0));
}

export const readImage = defineRpc({
  name: "read-image",
  input: z.object({ file: itemFile, line: z.string(), nth: z.number().int().nonnegative(), name: z.string() }),
  output: z.string(),
});

export const listItems = defineRpc({
  name: "list-items",
  input: z.object({ project: z.string().optional() }),
  output: z.object({
    dir: z.string(), fileCount: z.number(), items: z.array(item),
    tabs: z.object({ pending: z.string(), recent: z.string(), project: z.string() }),
    doneLabel: z.string(),
    views: z.object({
      pending: z.array(z.number()), recent: z.array(z.number()),
      project: z.array(z.object({ file: z.string(), open: z.array(z.number()), done: z.array(z.number()), accept: snapshot })),
    }),
  }),
});

export const itemsChanged = defineSubscription({
  name: "items-changed",
  input: z.object({ revision: z.string().optional() }),
  event: z.literal("changed"),
});

const notification = z.union([
  z.object({ to: z.string(), role: z.enum(["owner", "original"]) }),
  z.object({ reason: z.string() }),
]);

export const actOnItem = defineRpc({
  name: "act-on-item",
  input: z.object({
    dir: z.string(),
    file: itemFile,
    line: z.string(),
    nth: z.number().int().nonnegative(),
    action: z.enum(["toggle", "confirm", "accept", "reject", "comment", "decide"]),
    note: z.string().optional(),
  }),
  output: z.object({
    written: z.literal(true),
    notification,
  }),
});

export type ActionInput = RpcInput<typeof actOnItem>;

// 按项目批量验收：snapshot 是第一次点击时该文件的验收快照，dir 是那时的事项目录。
export const acceptProject = defineRpc({
  name: "accept-project",
  input: z.object({ dir: z.string(), file: itemFile, snapshot }),
  output: z.object({
    accepted: z.array(z.string()),
    skipped: z.number(),
    notification,
  }),
});
