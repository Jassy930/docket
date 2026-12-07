import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readGroups, watchItems } from "./server/items";
import { itemsChanged, listItems } from "./shared/items";
import { projectProgress } from "./shared/projects";
import { readProjects } from "./server/projects";

export default function contribute(server: PluginServerContext) {
  server.handle(listItems, readGroups);
  server.handle(itemsChanged, watchItems);
  server.handle(projectProgress, readProjects);
  return () => {};
}
