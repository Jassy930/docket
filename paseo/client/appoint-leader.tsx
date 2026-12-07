import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Pressable, ScrollView, Text } from "react-native";
import { appointLeader, listProjectKeys } from "../shared/leader";

export function AppointLeader({ params, theme: { colors }, host, layout }: PluginScreenProps) {
  const list = useRpc(listProjectKeys);
  const appoint = useRpc(appointLeader);
  const projects = useQuery({ queryKey: ["docket", host.id, "leader-projects"], queryFn: () => list({}) });
  const mutation = useMutation({ mutationFn: (project: string) => appoint({ agentId: params.agentId, project }) });
  return <ScrollView style={{ backgroundColor: colors.surface0 }} contentContainerStyle={{ padding: layout.compact ? 10 : 16, gap: 8 }}>
    <Text style={{ color: colors.foreground }}>选择由「{params.title || params.agentId}」负责的项目</Text>
    {projects.isPending && <Text style={{ color: colors.foregroundMuted }}>正在读取项目…</Text>}
    {projects.data?.length === 0 && <Text style={{ color: colors.foregroundMuted }}>事项目录中没有项目文件</Text>}
    {projects.data?.map(project =>
      <Pressable key={project} accessibilityRole="button" disabled={mutation.isPending || mutation.isSuccess}
        onPress={() => mutation.mutate(project)} style={{ padding: 10, backgroundColor: colors.surface2 }}>
        <Text style={{ color: colors.accent }}>{project}</Text>
      </Pressable>)}
    {(projects.error || mutation.error) && <Text selectable style={{ color: colors.statusDanger }}>
      {(projects.error || mutation.error)?.message}</Text>}
    {mutation.isPending && <Text style={{ color: colors.foregroundMuted }}>正在任命并发送上岗说明…</Text>}
    {mutation.data && <Text style={{ color: colors.statusSuccess }}>已任命为 {mutation.data.project} 的 leader，并已发送上岗说明</Text>}
  </ScrollView>;
}
