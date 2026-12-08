import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const dataSettings = defineSettings({
  id: "data", scope: "host", version: 1,
  schema: z.object({ dataHome: z.string().default(""), archiveEnabled: z.boolean().default(false) }),
});

export const listPreferences = defineSettings({
  id: "list", scope: "device", version: 1,
  schema: z.object({ expandedProjects: z.array(z.string()).default([]) }),
});
