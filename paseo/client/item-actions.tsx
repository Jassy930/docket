import type { PluginTheme } from "@getpaseo/plugin";
import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import type { ActionInput, Item } from "../shared/items";

export type SubmitAction = (input: ActionInput, onWritten?: () => void) => void;
export type ItemTarget = Pick<ActionInput, "dir" | "file" | "line" | "nth">;
type WithNote = "reject" | "comment" | "decide";
type Props = {
  item: Item; target: ItemTarget; colors: PluginTheme["colors"]; compact: boolean; busy: boolean;
  submit: SubmitAction;
};

const fieldLabel = { reject: "打回意见", comment: "评论内容", decide: "决定内容" };

export function ItemActions({ item, target, colors, compact, busy, submit }: Props) {
  const [draft, setDraft] = useState<{ action: WithNote; target: ItemTarget; text: string } | null>(null);
  function button(label: string, press: () => void, disabled = busy) {
    return <Pressable accessibilityRole="button" disabled={disabled} onPress={press}
      style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5, backgroundColor: colors.surface2 }}>
      <Text style={{ color: disabled ? colors.foregroundMuted : colors.accent }}>{label}</Text>
    </Pressable>;
  }
  const open = (action: WithNote) => setDraft({ action, target, text: "" });
  const row = { flexDirection: "row", flexWrap: "wrap", gap: 5 } as const;
  const editor = draft && <View style={{ gap: 8, padding: 10, backgroundColor: colors.surface1 }}>
    <Text style={{ color: colors.foreground }}>{fieldLabel[draft.action]} · {item.title}</Text>
    <TextInput autoFocus multiline accessibilityLabel={fieldLabel[draft.action]} value={draft.text}
      onChangeText={text => setDraft({ ...draft, text })} editable={!busy}
      style={{ color: colors.foreground, borderColor: colors.border, borderWidth: 1, borderRadius: 4, padding: 8 }} />
    <View style={row}>
      {button("提交", () => submit({ ...draft.target, action: draft.action, note: draft.text }, () => setDraft(null)),
        busy || !draft.text.trim())}
      {button("取消", () => setDraft(null))}
    </View>
  </View>;

  return <View style={{ gap: 4 }}>
    <View style={row}>
      {!item.done && item.flags.includes("待确认") && button("确认", () => void submit({ ...target, action: "confirm" }))}
      {!item.done && item.flags.includes("待验收") && <>
        {button("验收", () => void submit({ ...target, action: "accept" }))}
        {button("打回", () => open("reject"))}
      </>}
      {!item.done && item.flags.includes("介入") && button("拍板", () => open("decide"))}
      {button("评论", () => open("comment"))}
    </View>
    {compact && draft ? <Modal transparent visible animationType="slide" onRequestClose={() => setDraft(null)}>
      <View style={{ flex: 1, justifyContent: "flex-end", paddingBottom: 12 }}>{editor}</View>
    </Modal> : editor}
  </View>;
}
