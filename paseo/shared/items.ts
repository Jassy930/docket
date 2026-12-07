import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const item = z.object({
  key: z.string(),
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
  output: z.array(z.object({ file: z.string(), items: z.array(item) })),
});

export const itemsChanged = defineSubscription({
  name: "items-changed",
  input: z.object({}),
  event: z.literal("changed"),
});
