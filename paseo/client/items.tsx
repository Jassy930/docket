import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { Pressable, ScrollView, Text, View } from "react-native";
import { listItems } from "../shared/items";

export function ItemsScreen({ theme: { colors }, layout, host }: PluginScreenProps) {
  const readItems = useRpc(listItems);
  const query = useQuery({
    queryKey: ["herdr-todo", host.id, "list-items"],
    queryFn: () => readItems({}),
    retry: false,
  });
  const groups = query.data;
  const padding = layout.compact ? 12 : 24;
  const muted = { color: colors.foregroundMuted };
  const total = groups?.reduce((count, group) => count + group.items.length, 0);
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ paddingHorizontal: padding, paddingVertical: 10, flexDirection: "row",
        alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderColor: colors.border }}>
        <Text style={muted}>{query.isError ? "读取失败" : groups ? `${groups.length} 个文件 · ${total} 条事项` : "正在读取…"}</Text>
        <Pressable accessibilityRole="button" disabled={query.isFetching} onPress={() => query.refetch()}
          style={{ paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.surface2, borderRadius: 6 }}>
          <Text style={{ color: colors.foreground }}>{query.isFetching ? "刷新中…" : "刷新"}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding, gap: 24 }}>
        {query.isError ? <Text selectable style={{ color: colors.statusDanger }}>{query.error.message}</Text>
          : groups?.length === 0 ? <Text style={muted}>目录中没有 Markdown 文件。</Text>
          : groups?.map(({ file, items }) => (
            <View key={file} style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8,
                borderBottomWidth: 1, borderColor: colors.border, paddingBottom: 6 }}>
                <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: "600", fontSize: 17 }}>{file}</Text>
                <Text style={muted}>{items.length} 条</Text>
              </View>
              {items.map((item, index) => {
                const meta = [
                  ...item.tags.map(tag => `#${tag}`),
                  item.due && `截止 ${item.due}`,
                  item.agent && `agent:${item.agent}`,
                ].filter(Boolean).join("   ");
                return (
                  <View key={index} style={{ marginLeft: Math.min(item.indent * 6, 48), flexDirection: "row", gap: 8, paddingVertical: 4 }}>
                    <Text accessibilityLabel={item.done ? "已完成" : "未完成"} style={{ color: item.done ? colors.statusSuccess : colors.foregroundMuted }}>
                      {item.done ? "☑" : "☐"}
                    </Text>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text selectable style={{ color: item.done ? colors.foregroundMuted : colors.foreground }}>{item.title}</Text>
                      {!!meta && <Text selectable style={{ ...muted, fontSize: 12 }}>{meta}</Text>}
                    </View>
                  </View>
                );
              })}
            </View>
          ))}
      </ScrollView>
    </View>
  );
}
