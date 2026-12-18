import type { PluginTheme } from "@getpaseo/plugin";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { ProgressItem, ProgressState } from "../shared/projects";

import { AttachmentRow, type AttachmentScope } from "./attachments";
import { type ItemTarget, type SubmitAction, useItemActions } from "./item-actions";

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

type DetailProps = {
  scope: AttachmentScope; item: ProgressItem; items: ProgressItem[]; colors: Colors; select: (item: ProgressItem) => void;
  dir: string; compact: boolean; busy: boolean; submit: SubmitAction;
};

export function ProjectDetail({ item, items, colors, select, scope, dir, compact, busy, submit }: DetailProps) {
  const [open, setOpen] = useState(false);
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
  const metadata = item.tags.map(tag => "#" + tag);
  const flagColors: Record<string, string> = { 待确认: colors.statusWarning, 介入: colors.statusDanger, 待验收: colors.statusSuccess };
  const target: ItemTarget = { dir, file: item.file, line: item.line, nth: item.nth };
  const quoted = { borderLeftWidth: 2, borderColor: colors.accent, paddingLeft: 8 };
  if (item.agent) metadata.push("agent:" + item.agent);
  const { actions, button, comment, editor } = useItemActions({ item, target, scope, colors, compact, busy, submit, large: true });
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
    </View>
    {/* 操作排：状态行下面、现状块上面。主操作在前，评论、待处理评论、附图在后；后两个点开详细过程。 */}
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {actions}
      {comment}
      {item.pendingComments > 0 && button(`${item.pendingComments} 条待处理评论`, () => setOpen(!open), false)}
      {item.attachments.length > 0 && button(`📎 ${item.attachments.length}`, () => setOpen(!open), false)}
    </View>
    {editor}
    {/* 现状块只放日期、现状文字和纯展示标签。 */}
    <View style={{ gap: 6, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface0 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Text style={{ ...muted, fontWeight: "600" }}>现状</Text>
        {!!item.status.date && <Text style={muted}>{item.status.date}</Text>}
      </View>
      <Text selectable style={{ color: item.status.text ? colors.foreground : colors.foregroundMuted }}>{item.status.text || "还没有现状"}</Text>
      {((!item.done && item.flags.length > 0) || metadata.length > 0) && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {!item.done && item.flags.map(flag => <Text key={flag} style={{ color: flagColors[flag], fontSize: 12 }}>#{flag}</Text>)}
        {metadata.map(m => <Text key={m} selectable style={muted}>{m}</Text>)}
      </View>}
    </View>
    {(item.history.length > 0 || !!item.rest || !!item.prompt) && <Pressable accessibilityRole="button"
      accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
      <Text style={{ ...muted, fontWeight: "600" }}>{open ? "▾" : "▸"} 详细过程</Text>
    </Pressable>}
    {open && <View style={{ gap: 10 }}>
      {item.history.map((entry, i) => "image" in entry
        ? <AttachmentRow key={i} {...{ item, colors, scope }} image={item.attachments[entry.image]} />
        : <View key={i} style={quoted}><Text style={muted}>{entry.heading}</Text><Markdown>{entry.text}</Markdown></View>)}
      {!!item.rest && <Section title="详情" colors={colors}><Markdown>{item.rest}</Markdown></Section>}
      {!!item.prompt && <Section title="执行指令" colors={colors}>
        <View style={{ borderLeftWidth: 2, borderColor: colors.border, paddingLeft: 8 }}><Markdown>{item.prompt}</Markdown></View>
      </Section>}
    </View>}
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
