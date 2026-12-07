import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readGroups } from "./server/items";
import { listItems } from "./shared/items";

export default function contribute(server: PluginServerContext) {
  server.handle(listItems, readGroups);
  return () => {};
}
