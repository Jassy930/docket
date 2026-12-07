import { type PluginHostProps, type PluginWorkspacePanelProps, useRpc, useSettings, useSubscription, useWorkspace } from "@getpaseo/plugin/client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { dataSettings } from "../shared/settings";
import { actOnItem, type ActionInput, type Item, itemsChanged, listItems } from "../shared/items";
import { ItemRow } from "./item-row";

const filters = {
  今天: (item: Item) => item.isDue,
  未完成: (item: Item) => !item.done,
  全部: (_item: Item) => true,
  已完成: (item: Item) => item.done,
};
type Filter = keyof typeof filters;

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

export function ItemsPanel(props: PluginWorkspacePanelProps) {
  const project = useWorkspace(props.workspaceId, workspace => workspace.projectDisplayName);
  return <ItemsScreen {...props} project={project ?? undefined} />;
}

export function ItemsScreen({ theme: { colors }, layout, host, project }: PluginHostProps & { project?: string }) {
  const [filter, setFilter] = useState<Filter>("未完成");
  const [grouped, setGrouped] = useState(true);
  const { query, subscription, revision } = useItemGroups(host.id, project);
  const run = useRpc(actOnItem);
  const mutation = useMutation({
    mutationFn: ({ input }: { title: string; input: ActionInput }) => run(input),
    onSettled: () => query.refetch(),
  });
  const groups = query.data ?? [];
  const receipt = mutation.data?.notification;
  const all = groups.flatMap(group => group.items);
  const visible = groups.map(group => ({
    ...group,
    open: group.items.filter(filters.未完成).length,
    items: group.items.filter(filters[filter]),
  })).filter(group => group.items.length > 0);
  const padding = layout.compact ? 10 : 16;
  const muted = colors.foregroundMuted;
  const controls = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 } as const;
  const button = { paddingHorizontal: 7, paddingVertical: 5, borderRadius: 5 };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ paddingHorizontal: padding, paddingVertical: 8, gap: 6, borderBottomWidth: 1, borderColor: colors.border }}>
        <View style={{ ...controls, justifyContent: "space-between" }}>
          <Text style={{ color: muted }}>{query.isError ? "读取失败" : query.data ? `${groups.length} 个文件 · ${all.length} 条事项` : "正在读取…"}</Text>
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
        <View style={controls}>
          {(Object.keys(filters) as Filter[]).map(name => (
            <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: name === filter }}
              onPress={() => setFilter(name)} style={{ ...button, backgroundColor: name === filter ? colors.accent : colors.surface2 }}>
              <Text style={{ color: name === filter ? colors.accentForeground : muted }}>{name} {all.filter(filters[name]).length}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityState={{ selected: grouped }} onPress={() => setGrouped(!grouped)}
            style={{ ...button, backgroundColor: grouped ? colors.surface2 : colors.surface0 }}>
            <Text style={{ color: grouped ? colors.accent : muted }}>分组</Text>
          </Pressable>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding, gap: grouped ? 14 : 0 }}>
        {subscription.status === "error" && <Text selectable style={{ color: colors.statusDanger }}>自动刷新失败 · {subscription.error.message}</Text>}
        {query.isError ? <Text selectable style={{ color: colors.statusDanger }}>{query.error.message}</Text>
          : query.data && visible.length === 0 ? <Text style={{ color: muted }}>{groups.length ? "没有符合筛选的事项。" : "目录中没有 Markdown 文件。"}</Text>
          : visible.map(({ file, dir, open, items }) => (
            <View key={dir + "/" + file}>
              {grouped && <View style={{ ...controls, borderBottomWidth: 1, borderColor: colors.border, paddingBottom: 4 }}>
                <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: "600" }}>{file}</Text>
                <Text style={{ color: muted }}>{open} 条未完成</Text>
              </View>}
              {items.map(item => <ItemRow key={item.key} scope={[host.id, revision]} item={item} colors={colors} file={file} dir={dir}
                grouped={grouped} compact={layout.compact} busy={mutation.isPending} submit={(input, onWritten) =>
                  mutation.mutate({ title: item.title, input }, { onSuccess: onWritten })} />)}
            </View>
          ))}
      </ScrollView>
    </View>
  );
}
