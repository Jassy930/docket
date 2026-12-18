import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readGroups, readItemImage, watchItems } from "./server/items";
import { acceptProject, actOnItem, itemsChanged, listItems, readImage } from "./shared/items";
import { dataSettings } from "./shared/settings";
import { projectProgress } from "./shared/projects";
import { readProjects } from "./server/projects";
import { acceptItems, runAction } from "./server/actions";
import { createHost } from "./server/host";
import { expandHome, loadConfig, resolveDataHome } from "./server/generated/core.js";
import { registerLeader } from "./server/leader";
import { runMaintenance } from "./server/reminders";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(dataSettings);
  async function preferences() {
    const saved = await settings.read();
    if (saved.status !== "ready") throw new Error(saved.error);
    return saved.values;
  }
  function fromHome(dataHome: string) {
    const home = dataHome.trim();
    return loadConfig(home ? expandHome(home) : resolveDataHome(), { create: false });
  }

  const config = async () => fromHome((await preferences()).dataHome);
  registerLeader(server, config);
  server.handle(listItems, async input => readGroups(await config(), input));
  server.handle(readImage, async input => readItemImage(await config(), input));
  server.handle(itemsChanged, async (_, context) => watchItems((await config()).todoDir, context));
  server.handle(projectProgress, async (_, context) => readProjects(await config(), context));
  server.handle(actOnItem, async (input, { paseo }) => runAction(await config(), createHost(paseo), input));
  server.handle(acceptProject, async (input, { paseo }) => acceptItems(await config(), createHost(paseo), input));
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  async function tick() {
    try {
      const { dataHome, archiveEnabled } = await preferences();
      if (stopped) return;
      const archiveStillEnabled = async () => {
        if (!archiveEnabled || stopped) return false;
        const current = await preferences();
        return !stopped && current.archiveEnabled && current.dataHome === dataHome;
      };
      await runMaintenance(fromHome(dataHome), server.notifications, archiveStillEnabled);
    } catch (error) {
      console.error("Docket 提醒与归档", error);
    } finally {
      if (!stopped) timer = setTimeout(() => { running = tick(); }, 30_000);
    }
  }
  let running = tick();
  return async () => { stopped = true; clearTimeout(timer); await running; };
}
