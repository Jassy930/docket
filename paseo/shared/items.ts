import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const item = z.object({
  title: z.string(),
  done: z.boolean(),
  indent: z.number(),
  tags: z.array(z.string()),
  due: z.string().nullable(),
  agent: z.string().nullable(),
});

export const listItems = defineRpc({
  name: "list-items",
  input: z.object({}),
  output: z.array(z.object({ file: z.string(), items: z.array(item) })),
});
