import type { PluginTheme } from "@getpaseo/plugin";
import { useAgent } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Attachments, type AttachmentScope } from "./attachments";
import { ItemActions, type SubmitAction } from "./item-actions";
import type { Item } from "../shared/items";

type Colors = PluginTheme["colors"];

function Badge({ label, color, colors }: { label: string; color: string; colors: Colors }) {
  return (
    <View style={{ maxWidth: "100%", backgroundColor: colors.surface2, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2 }}>
      <Text style={{ color, fontSize: 12 }}>{label}</Text>
    </View>
  );
}

function AgentBadge({ id, colors }: { id: string; colors: Colors }) {
  const state = useAgent(id, agent => agent.attentionReason === "permission" ? "等待授权"
    : agent.status === "running" ? "工作中" : agent.status === "idle" ? "空闲" : agent.status);
  return <Badge label={`agent:${id}${state ? ` · ${state}` : ""}`} color={state === "工作中" ? colors.accent : colors.foregroundMuted} colors={colors} />;
}

export function ItemRow({ item, colors, file, dir, grouped, compact, busy, submit, scope, openProject }: {
  item: Item; colors: Colors; file: string; dir: string; grouped: boolean; compact: boolean; busy: boolean;
  openProject: () => void; submit: SubmitAction; scope: AttachmentScope;
}) {
  const target = { file, dir, line: item.line, nth: item.nth };
  const [details, setDetails] = useState<"open" | "closed" | null>(null);
  const expanded = details === null ? !item.done && item.flags.includes("待验收") : details === "open";
  const muted = colors.foregroundMuted;
  const flagColors: Record<string, string> = {
    待确认: colors.statusWarning, 介入: colors.statusDanger, 待验收: colors.statusSuccess,
  };
  const overdue = !item.done && item.dueLevel === "overdue";
  const today = !item.done && item.dueLevel === "today";
  const preview = item.status.text || item.prompt || item.thread[0]?.heading || (item.attachments.length ? "查看附图" : "");
  const quoted = { borderLeftWidth: 2, borderColor: colors.border, paddingLeft: 8, gap: 2 };
  return (
    <View style={{ marginLeft: item.indent * 7, flexDirection: "row", gap: 8, paddingVertical: 5 }}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: item.done, disabled: busy }}
        accessibilityLabel={`${item.done ? "取消勾选" : "勾选"}「${item.title}」`} disabled={busy} hitSlop={4}
        onPress={() => void submit({ ...target, action: "toggle" })} style={{
        width: 14, height: 14, borderRadius: 7, borderWidth: 1, marginTop: 3,
        borderColor: item.done ? colors.accent : overdue ? colors.statusDanger : muted,
        backgroundColor: item.done ? colors.accent : colors.surface0,
      }} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
          <Text accessibilityRole="link" onPress={openProject} style={{ flex: 1, color: item.done ? muted : colors.foreground,
            textDecorationLine: item.done ? "line-through" : "none" }}>{item.title}</Text>
          {item.dueText && <Text accessibilityLabel={item.due ?? undefined}
            style={{ color: overdue ? colors.statusDanger : today ? colors.statusWarning : muted, fontSize: 12 }}>{item.dueText}</Text>}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          {item.flags.map(flag => <Badge key={flag} label={`#${flag}`} color={flagColors[flag]} colors={colors} />)}
          {item.tags.map((tag, i) => <Badge key={`tag-${i}`} label={`#${tag}`} color={muted} colors={colors} />)}
          {item.attachments.length > 0 && <Badge label={`附图 ${item.attachments.length}`} color={muted} colors={colors} />}
          {item.pendingComments > 0 && <Badge label={`${item.pendingComments} 条待处理评论`} color={colors.statusWarning} colors={colors} />}
          {item.agent && (/^t[0-9a-z]+$/.test(item.agent) ? <Badge label={`Herdr 会话 ${item.agent}`} color={muted} colors={colors} />
            : <AgentBadge id={item.agent} colors={colors} />)}
          {!grouped && <Badge label={file} color={muted} colors={colors} />}
        </View>
        <ItemActions {...{ item, target, scope, colors, compact, busy, submit }} />
        {!!preview && <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
          accessibilityLabel={`${expanded ? "收起" : "展开"}「${item.title}」的详情`}
          onPress={() => setDetails(expanded ? "closed" : "open")}>
          <Text numberOfLines={1} style={{ color: muted, fontSize: 12 }}>
            {expanded ? "收起详情" : `▸ ${preview.replace(/\n/g, " ")}`}
          </Text>
        </Pressable>}
        {expanded && <>
          {!!item.status.date && <Text selectable style={{ color: colors.foreground }}>现状 · {item.status.date} · {item.status.text}</Text>}
          {!!item.detail && <Markdown>{item.detail}</Markdown>}
          {!!item.prompt && <View style={quoted}><Markdown>{item.prompt}</Markdown></View>}
          <Attachments {...{ item, colors, scope }} />
          {item.thread.map((entry, i) => (
            <View key={i} style={quoted}>
              <Text style={{ color: colors.accent, fontSize: 12 }}>{entry.heading}</Text>
              <Markdown>{entry.text}</Markdown>
            </View>
          ))}
        </>}
      </View>
    </View>
  );
}
