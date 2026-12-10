import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Image, Modal, Pressable, Text, View } from "react-native";
import { readImage, type Item } from "../shared/items";

type Props = {
  item: Item;
  colors: PluginTheme["colors"];
  scope: readonly [host: string, settingsRevision: string | undefined];
};

export function AttachmentRow({ item, image, colors, scope }: Props & { image: Item["attachments"][number] }) {
  const read = useRpc(readImage);
  const input = { file: item.file, line: item.line, nth: item.nth, name: image.path };
  const query = useQuery({ queryKey: ["docket", ...scope, "read-image", input], queryFn: () => read(input), retry: false });
  const [open, setOpen] = useState(false);
  const caption = image.caption || image.path;
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={`查看大图 · ${caption}`}
      disabled={!query.data} onPress={() => setOpen(true)} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      {query.data ? <Image source={{ uri: query.data }} resizeMode="contain" accessibilityLabel={caption}
        style={{ width: 120, maxWidth: "45%", height: 80, borderRadius: 4, backgroundColor: colors.surface2 }} />
        : <Text style={{ width: 120, color: colors.foregroundMuted }}>{query.isError ? "图片读取失败" : "正在读取图片…"}</Text>}
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ color: colors.foreground }}>{caption}</Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{image.date} · {image.source}</Text>
      </View>
    </Pressable>
    {open && query.data && <Modal visible onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, backgroundColor: colors.surface0, padding: 16, gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={{ flex: 1, color: colors.foreground }}>{caption}</Text>
          <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ padding: 8 }}>
            <Text style={{ color: colors.accent }}>关闭大图</Text>
          </Pressable>
        </View>
        <Image source={{ uri: query.data }} resizeMode="contain" accessibilityLabel={caption} style={{ flex: 1, width: "100%" }} />
      </View>
    </Modal>}
  </View>;
}

export function Attachments(props: Props) {
  if (!props.item.attachments.length) return null;
  return <View style={{ gap: 6 }}>
    <Text style={{ color: props.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>附图</Text>
    {props.item.attachments.map((image, i) => <AttachmentRow key={image.path + i} {...props} image={image} />)}
  </View>;
}

export type AttachmentScope = Props["scope"];
