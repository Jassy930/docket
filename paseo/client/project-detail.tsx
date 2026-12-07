import type { PluginTheme } from "@getpaseo/plugin";
import { Markdown } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { ProgressItem, ProgressState } from "../shared/projects";

import { Attachments, type AttachmentScope } from "./attachments";

export type Colors = PluginTheme["colors"];
export const stateStyle = {
  done: ["✓", "完成", "statusSuccess"], review: ["◆", "待验收", "accent"], blocked: ["●", "卡住", "statusDanger"],
  active: ["◐", "推进中", "statusWarning"], paused: ["◐", "停着", "foregroundMuted"],
  waiting: ["⏸", "等待", "foregroundMuted"], todo: ["○", "未开始", "border"],
} as const;

export function StateIcon({ state, colors }: { state: ProgressState; colors: Colors }) {
  const [icon, label, color] = stateStyle[state];
  return state === "active"
    ? <ActivityIndicator accessibilityLabel={label} size={14} color={colors[color]} />
    : <Text accessibilityLabel={label} style={{ width: 16, color: state === "todo" ? colors.foregroundMuted : colors[color] }}>{icon}</Text>;
}

function Section({ title, children, colors }: { title: string; children: ReactNode; colors: Colors }) {
  return <View style={{ gap: 5 }}>
    <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>{title}</Text>
    {children}
  </View>;
}

type DetailProps = { scope: AttachmentScope; item: ProgressItem; items: ProgressItem[]; colors: Colors; select: (item: ProgressItem) => void };

export function ProjectDetail({ item, items, colors, select, scope }: DetailProps) {
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  function link(index: number, key: string, indent = 0) {
    const target = items[index];
    return <Pressable key={key} accessibilityRole="button" onPress={() => select(target)}
      style={{ flexDirection: "row", alignItems: "baseline", paddingVertical: 4, paddingLeft: indent, gap: 5 }}>
      <StateIcon state={target.shown} colors={colors} />
      <Text style={{ flex: 1, color: colors.foreground, textDecorationLine: target.done ? "line-through" : "none" }}>
        {target.project !== item.project ? target.project + " / " : ""}{target.title}
      </Text>
    </Pressable>;
  }
  const metadata = [...item.flags, ...item.tags].map(tag => "#" + tag);
  if (item.agent) metadata.push("agent:" + item.agent);
  if (item.pendingComments) metadata.push(`${item.pendingComments} 条待处理评论`);
  return <View style={{ gap: 15 }}>
    <View style={{ gap: 5 }}>
      <Text style={muted}>{[item.project, item.parent].filter(Boolean).join(" / ")}</Text>
      <Text selectable accessibilityRole="header" style={{ color: colors.foreground, fontWeight: "600", fontSize: 18,
        textDecorationLine: item.done ? "line-through" : "none" }}>{item.title}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <StateIcon state={item.shown} colors={colors} />
        <Text style={muted}>{stateStyle[item.shown][1]}{item.shown !== item.own ? "（按子事项）" : ""}</Text>
        {!!item.dueText && <Text style={{ ...muted, color: item.isDue ? colors.statusWarning : colors.foregroundMuted }}>{item.dueText}</Text>}
      </View>
      {metadata.length > 0 && <Text selectable style={muted}>{metadata.join("   ")}</Text>}
    </View>
    {!!item.detail && <Section title="详情" colors={colors}><Markdown>{item.detail}</Markdown></Section>}
    <Attachments {...{ item, colors, scope }} />
    {item.thread.length > 0 && <Section title="对话" colors={colors}>{item.thread.map((entry, i) =>
      <View key={i} style={{ borderLeftWidth: 2, borderColor: colors.accent, paddingLeft: 8 }}>
        <Text style={muted}>{entry.heading}</Text><Markdown>{entry.text}</Markdown>
      </View>)}</Section>}
    {!!item.prompt && <Section title="执行指令" colors={colors}>
      <View style={{ borderLeftWidth: 2, borderColor: colors.border, paddingLeft: 8 }}><Markdown>{item.prompt}</Markdown></View>
    </Section>}
    {item.prerequisites.length > 0 && <Section title={`前置事项 · ${item.met}/${item.prerequisites.length} 已完成`} colors={colors}>
      {item.prerequisites.map(({ id, index }, n) => index === null
        ? <Text key={n} style={{ color: colors.statusDanger }}>未找到 {id}</Text> : link(index, String(n)))}
    </Section>}
    {item.dependents.length > 0 && <Section title={`依赖此项 · ${item.dependents.length}`} colors={colors}>
      {item.dependents.map((index, n) => <View key={n}>
        {link(index, "direct")}
        {items[index].dependents.filter(i => items[i].key !== item.key).map((i, j) => link(i, String(j), 16))}
      </View>)}
    </Section>}
    {item.sub.total > 0 && <Section title={`子事项 · ${item.sub.done}/${item.sub.total} 已完成`} colors={colors}>
      {item.children.map(i => link(i, String(i), Math.max(0, items[i].indent - item.indent - 2) * 7))}
    </Section>}
  </View>;
}
