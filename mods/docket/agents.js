// Herdr 可以连接多台机器，同一个 key 在不同机器上的启动命令可能不同。
import { ui } from "./i18n.js";

export function installedAgents(cache, machine, first) {
  const entries = cache?.machines?.[machine]?.agents ?? [];
  return entries.filter((a) => a.installed)
    .sort((a, b) => Number(b.key === first) - Number(a.key === first));
}

export async function refreshAgentCache(machine, entries, path, readTextFile, writeTextFile) {
  const snapshot = {
    machine,
    updatedAt: new Date().toISOString(),
    agents: entries.map(({ key, name, run, installed }) => ({ key, name, run, installed })),
  };
  // 侧栏和进展页可能同时刷新。写入冲突时保留另一个视图刚写入的机器记录。
  for (let attempt = 0; ; attempt++) {
    const before = await readTextFile(path);
    const machines = before ? JSON.parse(before).machines : {};
    const cache = { machines: { ...machines, [machine]: snapshot } };
    try {
      await writeTextFile(path, JSON.stringify(cache, null, 2), before);
      return cache;
    } catch (err) {
      if (attempt >= 2 || await readTextFile(path) === before) throw err;
    }
  }
}

export function launchArgs(cache, machine, config, key, task, terminals) {
  const words = ui[config.lang];
  const installed = installedAgents(cache, machine, config.policy.defaultAgent);
  const agent = installed.find((a) => a.key === key);
  if (!agent?.run?.length) {
    const keys = installed.map((a) => a.key).join(config.lang === "zh" ? "、" : ", ") || words.noKeys;
    throw new Error(words.unavailableAgent(machine, key, keys));
  }
  const options = config.agents[key];
  const limit = config.policy.limits[key];
  if (limit != null) {
    const app = options?.app ?? key;
    const count = terminals.filter((t) => t.state === "live" && t.agent === app).length;
    if (count >= limit) throw new Error(words.agentLimit(key, count, limit));
  }

  const argv = [...agent.run, ...(options?.extraArgs ?? [])];
  if (options?.taskArg != null) return { argv: [...argv, ...options.taskArg, task] };
  return { argv, task };
}
