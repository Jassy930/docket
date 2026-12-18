import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { item, snapshot } from "./items";

export const states = ["done", "review", "blocked", "active", "paused", "waiting", "todo"] as const;
const state = z.enum(states);
export type ProgressState = z.infer<typeof state>;

const progressItem = item.extend({
  project: z.string(),
  parent: z.string().nullable(),
  own: state,
  shown: state,
  sub: z.object({ done: z.number(), total: z.number() }),
  children: z.array(z.number()),
  prerequisites: z.array(z.object({ id: z.string(), index: z.number().nullable() })),
  met: z.number(),
  dependents: z.array(z.number()),
  downstreamOpen: z.number(),
});

const project = z.object({
  file: z.string(), name: z.string(), total: z.number(), open: z.number(), done: z.number(),
  segments: z.array(z.object({ state, count: z.number() })),
  rows: z.array(z.number()), doneRoots: z.number(),
  accept: snapshot, // 批量验收的首击快照
});

export type ProgressItem = z.infer<typeof progressItem>;
export type Project = z.infer<typeof project>;
export const projectProgress = defineRpc({
  name: "project-progress",
  input: z.object({}),
  output: z.object({ dir: z.string(), projects: z.array(project), items: z.array(progressItem), initialKey: z.string().nullable() }),
});
