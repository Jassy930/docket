import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readGroups, readItemImage, watchItems } from "./server/items";
import { actOnItem, itemsChanged, listItems, readImage } from "./shared/items";
import { dataSettings } from "./shared/settings";
import { projectProgress } from "./shared/projects";
import { readProjects } from "./server/projects";
import { runAction } from "./server/actions";
import { createHost } from "./server/host";
import { expandHome, loadConfig, resolveDataHome } from "./server/generated/core.js";
import { registerLeader } from "./server/leader";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(dataSettings);
  async function config() {
    const saved = await settings.read();
    if (saved.status !== "ready") throw new Error(saved.error);
    const home = saved.values.dataHome.trim();
    return loadConfig(home ? expandHome(home) : resolveDataHome(), { create: false });
  }

  registerLeader(server, config);
  server.handle(listItems, async input => readGroups(await config(), input));
  server.handle(readImage, async input => readItemImage(await config(), input));
  server.handle(itemsChanged, async (_, context) => watchItems((await config()).todoDir, context));
  server.handle(projectProgress, async (_, context) => readProjects(await config(), context));
  server.handle(actOnItem, async (input, { paseo }) => runAction(await config(), createHost(paseo), input));
  return () => {};
}
