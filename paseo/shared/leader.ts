import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const listProjectKeys = defineRpc({
  name: "list-project-keys", input: z.object({}), output: z.array(z.string()),
});

export const appointLeader = defineRpc({
  name: "appoint-leader", input: z.object({ agentId: z.string().min(1), project: z.string().min(1) }),
  output: z.object({ project: z.string() }),
});
