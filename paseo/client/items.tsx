import { type PluginHostProps, type PluginWorkspacePanelProps, useRpc, useSettings, useSubscription, useWorkspace } from "@getpaseo/plugin/client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { dataSettings, listPreferences } from "../shared/settings";
import { acceptProject, actOnItem, type ActionInput, type Armed, itemsChanged, keepArmed, listItems } from "../shared/items";
import { ItemRow } from "./item-row";

type Filter = "pending" | "recent" | "project";

export function useItemGroups(hostId: string, project?: string) {
  const readItems = useRpc(listItems);
  const settings = useSettings(dataSettings);
  const revision = settings.status === "ready" ? settings.revision : undefined;
  const query = useQuery({
    queryKey: ["docket", hostId, "list-items", project, revision],
    queryFn: () => readItems(project ? { project } : {}),
    retry: false,
  });
  const subscription = useSubscription(itemsChanged, { revision }, () => { void query.refetch(); });
  return { query, subscription, revision };
}

type ItemNavigation = { openProjectItem: (key: string) => void };

export function ItemsPanel(props: PluginWorkspacePanelProps & ItemNavigation) {
  const project = useWorkspace(props.workspaceId, workspace => workspace.projectDisplayName);
  return <ItemsScreen {...props} project={project ?? undefined} />;
}

export function ItemsScreen({ theme: { colors }, layout, host, project, openProjectItem }: PluginHostProps & ItemNavigation & { project?: string }) {
  const [filter, setFilter] = useState<Filter>("pending");
  const preferences = useSettings(listPreferences);
  const { query, subscription, revision } = useItemGroups(host.id, project);
  const run = useRpc(actOnItem);
  const mutation = useMutation({
    mutationFn: ({ input }: { title: string; input: ActionInput }) => run(input),
    onSettled: () => query.refetch(),
  });
  const acceptAll = useRpc(acceptProject);
  const bulk = useMutation({
    mutationFn: ({ dir, file, snapshot }: Armed) => acceptAll({ dir, file, snapshot }),
    onSettled: () => query.refetch(),
  });
  // “全部通过”第一次点只记下当时的验收快照并进入确认态，几秒内再点才执行；移开、超时或 keepArmed 不成立时复原。
  const [armed, setArmed] = useState<Armed | null>(null);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  const data = query.data;
  const now = { host: host.id, revision, filter, data };
  useEffect(() => { if (armed && !keepArmed(armed, now)) setArmed(null); });
  const busy = mutation.isPending || bulk.isPending;
  const receipt = mutation.data?.notification;
  const bulkReceipt = bulk.data;
  const counts = { pending: data?.views.pending.length, recent: data?.views.recent.length, project: data?.items.length };
  const expanded = preferences.status === "ready" ? preferences.values.expandedProjects : [];
  function toggleDone(key: string) {
    if (preferences.status !== "ready") return;
    const expandedProjects = expanded.includes(key) ? expanded.filter(k => k !== key) : [...expanded, key];
    void preferences.save({ expandedProjects }, preferences.revision);
  }
  const padding = layout.compact ? 10 : 16;
  const muted = colors.foregroundMuted;
  const controls = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 } as const;
  const button = { paddingHorizontal: 7, paddingVertical: 5, borderRadius: 5 };

  function row(index: number) {
    if (!data) return null;
    const item = data.items[index];
    return <ItemRow key={item.key} scope={[host.id, revision]} item={item} colors={colors} file={item.file} dir={data.dir}
      openProject={() => openProjectItem(item.key)} grouped={filter === "project"} compact={layout.compact} busy={busy} submit={(input, onWritten) =>
        mutation.mutate({ title: item.title, input }, { onSuccess: onWritten })} />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ paddingHorizontal: padding, paddingVertical: 8, gap: 6, borderBottomWidth: 1, borderColor: colors.border }}>
        <View style={{ ...controls, justifyContent: "space-between" }}>
          <Text style={{ color: muted }}>{query.isError ? "读取失败" : data ? `${data.fileCount} 个文件 · ${data.items.length} 条事项` : "正在读取…"}</Text>
          <Pressable accessibilityRole="button" disabled={query.isFetching} onPress={() => query.refetch()} style={button}>
            <Text style={{ color: colors.accent }}>{query.isFetching ? "刷新中…" : "刷新"}</Text>
          </Pressable>
        </View>
        {receipt && <View accessibilityLiveRegion="polite">
          <Text selectable style={{ color: colors.statusSuccess }}>已写入 · {mutation.variables?.title}</Text>
          <Text selectable style={{ color: muted }}>{"to" in receipt
            ? `已通知${receipt.role === "owner" ? "负责人" : "原会话"} · ${receipt.to}`
            : `未通知（${receipt.reason}）`}</Text>
        </View>}
        {mutation.isError && <Text selectable style={{ color: colors.statusDanger }}>{mutation.error.message}</Text>}
        {bulkReceipt && <View accessibilityLiveRegion="polite">
          <Text selectable style={{ color: colors.statusSuccess }}>已通过 {bulkReceipt.accepted.length} 项 · {bulk.variables?.file}</Text>
          {bulkReceipt.skipped > 0 && <Text selectable style={{ color: colors.statusDanger }}>{bulkReceipt.skipped} 项在确认前有变动，没有勾选，请重新确认</Text>}
          <Text selectable style={{ color: muted }}>{"to" in bulkReceipt.notification
            ? `已通知负责人 · ${bulkReceipt.notification.to}` : `未通知（${bulkReceipt.notification.reason}）`}</Text>
        </View>}
        {bulk.isError && <Text selectable style={{ color: colors.statusDanger }}>{bulk.error.message}</Text>}
        <View style={controls}>
          {data && (Object.keys(data.tabs) as Filter[]).map(name => (
            <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: name === filter }}
              onPress={() => setFilter(name)} style={{ ...button, backgroundColor: name === filter ? colors.accent : colors.surface2 }}>
              <Text style={{ color: name === filter ? colors.accentForeground : muted }}>{data.tabs[name]} {counts[name]}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding, gap: filter === "project" ? 14 : 0 }}>
        {subscription.status === "error" && <Text selectable style={{ color: colors.statusDanger }}>自动刷新失败 · {subscription.error.message}</Text>}
        {query.isError ? <Text selectable style={{ color: colors.statusDanger }}>{query.error.message}</Text>
          : !data ? null : counts[filter] === 0 ? <Text style={{ color: muted }}>{data.fileCount ? "没有符合筛选的事项。" : "目录中没有 Markdown 文件。"}</Text>
          : filter !== "project" ? data.views[filter].map(row)
          : data.views.project.map(({ file, open, done, accept }) => {
            const key = data.dir + "/" + file;
            const showDone = expanded.includes(key);
            const mine = armed?.file === file && keepArmed(armed, now) ? armed : null;
            return <View key={key}>
              <View style={{ ...controls, borderBottomWidth: 1, borderColor: colors.border, paddingBottom: 4 }}>
                <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: "600" }}>{file}</Text>
                <Text style={{ color: muted }}>{open.length} 条未完成</Text>
                {accept.length > 0 && <Pressable accessibilityRole="button" disabled={busy}
                  onHoverOut={() => mine && setArmed(null)}
                  onPress={() => {
                    if (!mine) return setArmed({ host: host.id, dir: data.dir, revision, file, snapshot: accept });
                    setArmed(null);
                    bulk.mutate(mine);
                  }}
                  style={{ ...button, backgroundColor: mine ? colors.statusSuccess : colors.surface2 }}>
                  <Text style={{ color: mine ? colors.accentForeground : colors.statusSuccess }}>
                    {mine ? `确认通过 ${mine.snapshot.length} 项` : `全部通过 ${accept.length}`}</Text>
                </Pressable>}
              </View>
              {open.map(row)}
              {done.length > 0 && <Pressable accessibilityRole="button" accessibilityState={{ expanded: showDone }}
                disabled={preferences.status !== "ready" || preferences.saving} onPress={() => toggleDone(key)} style={button}>
                <Text style={{ color: muted }}>{showDone ? "▾" : "▸"} {data.doneLabel} {done.length}</Text>
              </Pressable>}
              {showDone && done.map(row)}
            </View>;
          })}
        {preferences.saveError && <Text style={{ color: colors.statusDanger }}>{preferences.saveError}</Text>}
      </ScrollView>
    </View>
  );
}
