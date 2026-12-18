import type { PluginTheme } from "@getpaseo/plugin";
import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import type { ActionInput, Item } from "../shared/items";
import type { AttachmentScope } from "./attachments";

export type SubmitAction = (input: ActionInput, onWritten?: () => void) => void;
export type ItemTarget = Pick<ActionInput, "dir" | "file" | "line" | "nth">;
type WithNote = "reject" | "comment" | "decide";
type Props = {
  item: Item; target: ItemTarget; scope: AttachmentScope; colors: PluginTheme["colors"]; compact: boolean; busy: boolean;
  submit: SubmitAction; large?: boolean;
};

const fieldLabel = { reject: "打回意见", comment: "评论内容", decide: "决定内容" };
const actionLabel = { reject: "「打回」", comment: "「评论」", decide: "「拍板」" };

// 返回按事项标签出现的操作按钮、评论按钮和输入框，由调用方决定摆放。
// large：项目进展页的操作排，按钮高 30、字号 13；主操作填强调色，打回用警示色描边，其余描边普通样式。侧栏不传，保持小按钮。
export function useItemActions({ item, target, scope, colors, compact, busy, submit, large = false }: Props) {
  const [draft, setDraft] = useState<{ action: WithNote; target: ItemTarget; scope: AttachmentScope; text: string } | null>(null);
  // 草稿记下打开时的主机、设置版本和事项位置。刷新后同一事项的整行或序号可能已变，旧目标会写到另一条事项上，
  // 所以不一致时只保留文字、不提交；用户再点一次打回、评论或拍板，才改用当前事项。
  const stale = !!draft && !(draft.scope[0] === scope[0] && draft.scope[1] === scope[1] && draft.target.dir === target.dir
    && draft.target.file === target.file && draft.target.line === target.line && draft.target.nth === target.nth);
  function button(label: string, press: () => void, disabled = busy, kind: "plain" | "primary" | "danger" = "plain") {
    const fg = disabled ? colors.foregroundMuted : !large ? colors.accent
      : kind === "primary" ? colors.accentForeground : kind === "danger" ? colors.statusDanger : colors.foreground;
    return <Pressable key={label} accessibilityRole="button" disabled={disabled} onPress={press}
      style={large ? { paddingHorizontal: 12, minHeight: 30, justifyContent: "center", borderRadius: 6, opacity: disabled ? 0.6 : 1,
        backgroundColor: kind === "primary" ? colors.accent : "transparent", borderWidth: kind === "primary" ? 0 : 1,
        borderColor: kind === "danger" ? colors.statusDanger : colors.border }
        : { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5, backgroundColor: colors.surface2 }}>
      <Text style={{ color: fg, fontSize: large ? 13 : undefined, fontWeight: large && kind !== "plain" ? "600" : undefined }}>{label}</Text>
    </Pressable>;
  }
  const open = (action: WithNote) => setDraft({ action, target, scope, text: draft?.text ?? "" });
  const editor = draft && <View style={{ gap: 8, padding: 10, backgroundColor: colors.surface1 }}>
    <Text style={{ color: colors.foreground }}>{fieldLabel[draft.action]} · {item.title}</Text>
    <TextInput autoFocus multiline accessibilityLabel={fieldLabel[draft.action]} value={draft.text}
      onChangeText={text => setDraft({ ...draft, text })} editable={!busy}
      style={{ color: colors.foreground, borderColor: colors.border, borderWidth: 1, borderRadius: 4, padding: 8 }} />
    {stale && <Text selectable style={{ color: colors.statusDanger }}>
      事项在刷新后有变动，这份草稿没有提交。请核对当前事项，再点一次{actionLabel[draft.action]}重新选定，文字会保留。</Text>}
    <View style={row}>
      {button("提交", () => { if (!stale) submit({ ...draft.target, action: draft.action, note: draft.text }, () => setDraft(null)); },
        busy || stale || !draft.text.trim())}
      {button("取消", () => setDraft(null))}
    </View>
  </View>;
  const actions = item.done ? [] : [
    item.flags.includes("待确认") && button("确认", () => void submit({ ...target, action: "confirm" }), busy, "primary"),
    item.flags.includes("待验收") && button("验收", () => void submit({ ...target, action: "accept" }), busy, "primary"),
    item.flags.includes("待验收") && button("打回", () => open("reject"), busy, "danger"),
    item.flags.includes("介入") && button("拍板", () => open("decide"), busy, "primary"),
  ].filter(Boolean);
  return {
    actions, button, comment: button("评论", () => open("comment")),
    editor: compact && draft ? <Modal transparent visible animationType="slide" onRequestClose={() => setDraft(null)}>
      <View style={{ flex: 1, justifyContent: "flex-end", paddingBottom: 12 }}>{editor}</View>
    </Modal> : editor,
  };
}

const row = { flexDirection: "row", flexWrap: "wrap", gap: 5 } as const;

export function ItemActions(props: Props) {
  const { actions, comment, editor } = useItemActions(props);
  return <View style={{ gap: 4 }}>
    <View style={row}>{actions}{comment}</View>
    {editor}
  </View>;
}
