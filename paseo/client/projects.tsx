import { type PluginScreenProps, useRpc, useSettings, useSubscription } from "@getpaseo/plugin/client";
import { dataSettings } from "../shared/settings";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { actOnItem, type ActionInput, itemsChanged } from "../shared/items";
import { type Project, type ProgressItem, projectProgress } from "../shared/projects";
import { type Colors, ProjectDetail, StateIcon, stateStyle } from "./project-detail";
import { useAcceptAll } from "./accept-all";

function ProjectCard({ project, selected, onPress, colors }: { project: Project; selected: boolean; onPress: () => void; colors: Colors }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
    style={{ flexGrow: 1, flexBasis: 212, maxWidth: 300, minWidth: 185, padding: 11, gap: 7, borderRadius: 8,
      borderWidth: 1, borderColor: selected ? colors.accent : colors.border, backgroundColor: selected ? colors.surface2 : colors.surface1 }}>
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
      <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontWeight: "600" }}>{project.name}</Text>
      <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>未完成 {project.open}</Text>
    </View>
    <View accessibilityLabel={`完成 ${project.done}/${project.total}`}
      style={{ height: 6, flexDirection: "row", borderRadius: 3, overflow: "hidden", backgroundColor: colors.surface2 }}>
      {project.segments.map(({ state, count }) => <View key={state} style={{ flex: count, backgroundColor: colors[stateStyle[state][2]] }} />)}
    </View>
    <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
      完成 {project.done}/{project.total}{project.segments.filter(s => s.state !== "done").map(s => ` · ${stateStyle[s.state][1]} ${s.count}`).join("")}
    </Text>
  </Pressable>;
}

function TaskRow({ item, items, selected, select, colors }: { item: ProgressItem; items: ProgressItem[]; selected: boolean; select: () => void; colors: Colors }) {
  const note = [
    ...item.flags.map(tag => "#" + tag), item.sub.total && `子项 ${item.sub.done}/${item.sub.total}`,
    item.prerequisites.length && `前置 ${item.met}/${item.prerequisites.length}`, item.downstreamOpen && `下游 ${item.downstreamOpen}`,
    item.attachments.length && `附图 ${item.attachments.length}`, item.pendingComments && `待处理评论 ${item.pendingComments}`, item.agent,
  ].filter(Boolean).join(" · ");
  return <Pressable accessibilityRole="button" accessibilityLabel={item.title} accessibilityState={{ selected }} onPress={select}
    style={{ paddingVertical: 6, paddingRight: 6, paddingLeft: 7 + item.indent * 8, flexDirection: "row", gap: 7,
      borderRadius: 4, borderLeftWidth: 2, borderColor: selected ? colors.accent : colors.surface0,
      backgroundColor: selected ? colors.surface2 : colors.surface0 }}>
    <StateIcon state={item.shown} colors={colors} />
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ color: item.indent ? colors.foregroundMuted : colors.foreground }}>{item.title}</Text>
      {item.indent === 0 && item.sub.total > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 2 }}>
        {item.children.map(i => <View key={i} style={{ width: 7, height: 8, borderRadius: 2,
          backgroundColor: colors[stateStyle[items[i].own][2]] }} />)}
      </View>}
      {!!note && <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>{note}</Text>}
    </View>
  </Pressable>;
}

export function ProjectsScreen({ host, params, layout: { compact }, theme: { colors } }: PluginScreenProps) {
  const settings = useSettings(dataSettings);
  const revision = settings.status === "ready" ? settings.revision : undefined;
  const read = useRpc(projectProgress);
  const query = useQuery({ queryKey: ["docket", host.id, "project-progress", revision], queryFn: () => read({}), retry: false });
  const changes = useSubscription(itemsChanged, { revision }, () => { void query.refetch(); });
  const act = useRpc(actOnItem);
  const mutation = useMutation({ mutationFn: (input: ActionInput) => act(input), onSettled: () => query.refetch() });
  const [projectFile, setProject] = useState<Project["file"] | null>(null);
  const [selection, setSelection] = useState<ProgressItem["key"]>();
  const [detailOpen, setDetailOpen] = useState(false);
  const data = query.data;
  const list = useRef<ScrollView>(null);
  const consumed = useRef<string | undefined>(undefined);
  const [reveal, setReveal] = useState<string>();
  useEffect(() => {
    if (!data || consumed.current === params.item) return;
    consumed.current = params.item;
    const target = data.items.find(it => it.key === params.item);
    if (!target) return;
    setSelection(target.key);
    setProject(current => current === null ? null : target.file);
    setDetailOpen(true);
    setReveal(target.key);
  }, [data, params.item]);

  const selected = data?.items.find(it => it.key === (selection ?? data.initialKey));
  const projects = data?.projects.filter(p => p.open || p.file === selected?.file) ?? [];
  const picked = projects.find(p => p.file === projectFile);
  const visible = picked ? [picked] : projects;
  const select = (item: ProgressItem) => { setReveal(undefined); setSelection(item.key); setDetailOpen(true); };
  // 详情页单独占满屏时（窄屏）或读取失败时左表不显示，按钮也不在。
  const acceptAll = useAcceptAll({ host: host.id, revision, dir: data?.dir, shown: query.isError || (compact && detailOpen) ? [] : visible,
    colors, busy: mutation.isPending, refetch: () => query.refetch() });
  const muted = { color: colors.foregroundMuted };
  const cards = projects.map(project => <ProjectCard key={project.file} project={project} selected={project === picked}
    colors={colors} onPress={() => setProject(project === picked ? null : project.file)} />);
  return <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
    {changes.status === "error" && <Text style={{ color: colors.statusDanger }}>自动刷新失败 · {changes.error.message}</Text>}
    {mutation.isError && <Text selectable style={{ color: colors.statusDanger, padding: 8 }}>{mutation.error.message}</Text>}
    <View style={{ paddingHorizontal: 8 }}>{acceptAll.receipt}</View>
    {query.isError ? <Pressable onPress={() => query.refetch()} accessibilityRole="button" style={{ padding: 12 }}>
      <Text style={{ color: colors.statusDanger }}>{query.error.message} · 重试</Text>
    </Pressable> : !data || !projects.length ? <Text style={{ ...muted, padding: 16 }}>{data ? "没有未完成的项目。" : "正在读取项目…"}</Text>
      : <>
        {(!compact || !detailOpen) && (compact
          ? <View><ScrollView horizontal contentContainerStyle={{ gap: 8, padding: 10 }}>{cards}</ScrollView></View>
          : <View style={{ flexDirection: "row", flexWrap: "wrap", padding: 12, gap: 8 }}>{cards}</View>)}
        <View style={{ flex: 1, flexDirection: "row", borderTopWidth: 1, borderColor: colors.border }}>
          {(!compact || !detailOpen) && <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ padding: 12 }}>
            {visible.flatMap(p => {
              const index = selected?.file === p.file ? data.items.indexOf(selected) : -1;
              const rows = index >= 0 && !p.rows.includes(index) ? [...p.rows, index] : p.rows;
              return [
                <View key={`project:${p.file}`} style={{ flexDirection: "row", alignItems: "center", gap: 8,
                  marginTop: p === visible[0] ? 0 : 14, marginBottom: 5 }}>
                  <Text accessibilityRole="header" style={{ flex: 1, color: colors.foreground, fontWeight: "600" }}>{p.name}</Text>
                  {acceptAll.button(p.file, p.accept)}
                </View>,
                ...rows.map(i => {
                  const item = data.items[i];
                  const row = <TaskRow key={item.key} item={item} items={data.items} selected={item === selected}
                    select={() => select(item)} colors={colors} />;
                  if (item.key !== reveal) return row;
                  // 直接子行的布局坐标与 ScrollView.scrollTo 使用同一原点。
                  return <View key={item.key} onLayout={e => {
                    list.current?.scrollTo({ y: e.nativeEvent.layout.y, animated: false });
                    setReveal(undefined);
                  }}>{row}</View>;
                }),
                p.doneRoots > 0 && <Text key={`done:${p.file}`} style={{ ...muted, fontSize: 12, marginTop: 5 }}>已完成 {p.doneRoots} 件顶层事项</Text>,
              ];
            })}
          </ScrollView>}
          {(!compact || detailOpen) && <ScrollView key={selected?.key ?? "empty"} style={{ flex: compact ? 1 : 0.85, backgroundColor: colors.surface1,
            borderLeftWidth: compact ? 0 : 1, borderColor: colors.border }} contentContainerStyle={{ padding: 16, gap: 14 }}>
            {compact && <Pressable accessibilityRole="button" onPress={() => setDetailOpen(false)}><Text style={{ color: colors.accent }}>‹ 返回项目进展</Text></Pressable>}
            {selected ? <ProjectDetail scope={[host.id, revision]} item={selected} items={data.items} colors={colors} select={select}
              dir={data.dir} compact={compact} busy={mutation.isPending || acceptAll.pending}
              submit={(input, onWritten) => mutation.mutate(input, { onSuccess: onWritten })} />
              : <Text style={muted}>{selection ? "选中的事项已移出清单。" : "选择一条事项查看详情。"}</Text>}
          </ScrollView>}
        </View>
      </>}
  </View>;
}
