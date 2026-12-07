import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readGroups, watchItems } from "./server/items";
import { itemsChanged, listItems } from "./shared/items";

export default function contribute(server: PluginServerContext) {
  server.handle(listItems, readGroups);
  server.handle(itemsChanged, watchItems);
  return () => {};
}
