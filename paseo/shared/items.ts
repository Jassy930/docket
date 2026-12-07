import { defineRpc, defineSubscription, type RpcInput } from "@getpaseo/plugin";
import { z } from "zod";

export const item = z.object({
  key: z.string(),
  line: z.string(),
  nth: z.number().int().nonnegative(),
  title: z.string(),
  done: z.boolean(),
  indent: z.number(),
  detail: z.string(),
  prompt: z.string(),
  thread: z.array(z.object({ heading: z.string(), text: z.string() })),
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

export const listItems = defineRpc({
  name: "list-items",
  input: z.object({ project: z.string().optional() }),
  output: z.array(z.object({ file: z.string(), dir: z.string(), items: z.array(item) })),
});

export const itemsChanged = defineSubscription({
  name: "items-changed",
  input: z.object({ revision: z.string().optional() }),
  event: z.literal("changed"),
});

export const actOnItem = defineRpc({
  name: "act-on-item",
  input: z.object({
    dir: z.string(),
    file: z.string().regex(/^[^/\\]+\.md$/),
    line: z.string(),
    nth: z.number().int().nonnegative(),
    action: z.enum(["toggle", "confirm", "accept", "reject", "comment", "decide"]),
    note: z.string().optional(),
  }),
  output: z.object({
    written: z.literal(true),
    notification: z.union([
      z.object({ to: z.string(), role: z.enum(["owner", "original"]) }),
      z.object({ reason: z.string() }),
    ]),
  }),
});

export type ActionInput = RpcInput<typeof actOnItem>;
