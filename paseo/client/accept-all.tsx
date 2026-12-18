import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { acceptProject, type AcceptSnapshot, type Armed, keepArmed } from "../shared/items";

type Shown = { file: string; accept: AcceptSnapshot }[];

// “全部通过 N → 确认通过 N 项”，事项页的项目分组和项目进展页共用：首击记下快照进入确认态，几秒内再点才执行；
// 移开、超时或 keepArmed 不成立（离开该视图、换目录或设置、项目被筛掉或消失、已无候选）时复原。
// shown 是当前视图里显示着按钮的项目，视图不显示按钮或读取失败时传 []。
// refetch 要返回刷新的 Promise：批量写完后到列表重读完成前 pending 保持为真，单项操作不会拿旧序号写入。
export function useAcceptAll({ host, revision, dir, shown, colors, busy, refetch }: {
  host: string; revision?: string; dir?: string; shown: Shown; colors: PluginTheme["colors"]; busy: boolean; refetch: () => Promise<unknown>;
}) {
  const accept = useRpc(acceptProject);
  const bulk = useMutation({ mutationFn: ({ dir, file, snapshot }: Armed) => accept({ dir, file, snapshot }), onSettled: refetch });
  const [armed, setArmed] = useState<Armed | null>(null);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  const live = armed && dir !== undefined && keepArmed(armed, { host, revision, filter: "project", data: { dir, views: { project: shown } } })
    ? armed : null;
  useEffect(() => { if (armed && !live) setArmed(null); });

  function button(file: string, snapshot: AcceptSnapshot) {
    if (!snapshot.length || dir === undefined) return null;
    const mine = live?.file === file ? live : null;
    return <Pressable accessibilityRole="button" disabled={busy || bulk.isPending}
      onHoverOut={() => mine && setArmed(null)}
      onPress={() => {
        if (!mine) return setArmed({ host, dir, revision, file, snapshot });
        setArmed(null);
        bulk.mutate(mine);
      }}
      style={{ paddingHorizontal: 7, paddingVertical: 5, borderRadius: 5, backgroundColor: mine ? colors.statusSuccess : colors.surface2 }}>
      <Text style={{ color: mine ? colors.accentForeground : colors.statusSuccess }}>
        {mine ? `确认通过 ${mine.snapshot.length} 项` : `全部通过 ${snapshot.length}`}</Text>
    </Pressable>;
  }

  const result = bulk.data;
  const receipt = <>
    {result && <View accessibilityLiveRegion="polite">
      <Text selectable style={{ color: colors.statusSuccess }}>已通过 {result.accepted.length} 项 · {bulk.variables?.file}</Text>
      {result.skipped > 0 && <Text selectable style={{ color: colors.statusDanger }}>{result.skipped} 项在确认前有变动，没有勾选，请重新确认</Text>}
      <Text selectable style={{ color: colors.foregroundMuted }}>{"to" in result.notification
        ? `已通知负责人 · ${result.notification.to}` : `未通知（${result.notification.reason}）`}</Text>
    </View>}
    {bulk.isError && <Text selectable style={{ color: colors.statusDanger }}>{bulk.error.message}</Text>}
  </>;
  return { pending: bulk.isPending, button, receipt };
}
