import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { type ProgressState, states } from "../shared/projects";
import { displayItem, readItemFiles } from "./items";
import { depGraph, effectiveStates, progressState, reach, subProgress, unmetDeps } from "./generated/parser.js";

const needsAttention = (state: ProgressState, flags: string[]) =>
  state === "blocked" || state === "review" || flags.includes("待确认");
const rank: Record<ProgressState, number> = { blocked: 0, review: 0, active: 1, paused: 2, waiting: 3, todo: 4, done: 5 };

export async function readProjects(_: unknown, { paseo }: PluginHandlerContext) {
  const files = await readItemFiles();
  const ids = new Set(files.groups.flatMap(group => group.items.flatMap(item =>
    !item.done && item.agent && !/^t[0-9a-z]+$/.test(item.agent) ? [item.agent] : [])));
  const live = new Map<string, string>();
  await Promise.all([...ids].map(async id => {
    const result = await paseo.agents.ref(id).refresh().catch(() => null);
    if (result && !result.agent.archivedAt) {
      const agent = result.agent;
      live.set(id, agent.pendingPermissions.length ? "blocked" : agent.activeTurn ? "working" : "idle");
    }
  }));
  return buildProjects(files, live);
}

export function buildProjects({ groups, today, lang }: Awaited<ReturnType<typeof readItemFiles>>, live: ReadonlyMap<string, string>) {
  const all = groups.flatMap(group => group.items);
  const graph = depGraph(all);
  const unmet = all.map(item => unmetDeps(all, item));
  const own = all.map((item, i): ProgressState => progressState(item, item.agent ? live.get(item.agent) ?? null : null, unmet[i]));
  const shown: ProgressState[] = effectiveStates(all, own);
  const byId = new Map(all.map((item, i) => [item.id, i]));

  const items = all.map((item, i) => {
    const sub = subProgress(all, i);
    return {
      ...displayItem(item, today, lang),
      project: item.group ?? "收件箱", parent: item.parent, own: own[i], shown: shown[i], sub,
      children: Array.from({ length: sub.total }, (_, j) => i + j + 1),
      prerequisites: item.deps.map((id: string) => ({ id, index: byId.get(id) ?? null })),
      met: item.deps.length - unmet[i].length,
      dependents: graph.down[i] as number[],
      downstreamOpen: [...reach(graph.down, i)].filter(k => !all[k].done).length,
    };
  });

  // 卡片逐条计自身状态，树上的父行才采用汇总了子事项的显示状态。
  let offset = 0;
  const projects = groups.map(({ file, items: parsed }) => {
    const indices = parsed.map((_, i) => offset + i);
    offset += parsed.length;
    const segments = states.map(state => ({ state, count: indices.filter(i => own[i] === state).length }))
      .filter(segment => segment.count > 0);
    const done = parsed.filter(item => item.done).length;
    const roots = indices.filter(i => !items[i].indent);
    const priority = (i: number) => needsAttention(shown[i], items[i].flags) ? 0 : rank[shown[i]];
    const rows = roots.filter(i => !items[i].done).sort((a, b) => priority(a) - priority(b))
      .flatMap(i => [i, ...items[i].children.filter(k => !items[k].done)]);
    return { file, name: parsed[0]?.group ?? "收件箱", total: parsed.length, done, open: parsed.length - done,
      segments, rows, doneRoots: roots.filter(i => items[i].done).length };
  }).filter(project => project.open > 0);

  const first = items.find(item => !item.done && needsAttention(item.own, item.flags))
    ?? items.find(item => item.own === "active");
  return { projects, items, initialKey: first?.key ?? null };
}
