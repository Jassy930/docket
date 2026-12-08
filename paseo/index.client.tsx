import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Text } from "react-native";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { AppointLeader } from "./client/appoint-leader";
import { DataSettings } from "./client/settings";
import { ItemsPanel, ItemsScreen, useItemGroups } from "./client/items";
import { ProjectsScreen } from "./client/projects";

function ItemsLink({ currentScreen, openScreen, host, theme }: PluginSidebarItemProps) {
  const { query } = useItemGroups(host.id);
  const count = query.data?.views.pending.length ?? 0;
  return (
    <SidebarRow
      icon="ListChecks"
      trailing={count > 0 && <Text accessibilityLabel={`待处理 ${count}`}
        style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{count}</Text>}
      active={currentScreen?.screenId === "items"}
      onPress={() => openScreen({ screenId: "items" })}
    />
  );
}

function ProjectsLink({ currentScreen, openScreen, host, theme }: PluginSidebarItemProps) {
  const { query } = useItemGroups(host.id);
  const count = query.data?.items.reduce((sum, item) => sum + item.attachments.length, 0) ?? 0;
  return <SidebarRow icon="LayoutDashboard"
    trailing={count > 0 && <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>附图 {count}</Text>}
    active={currentScreen?.screenId === "projects"}
    onPress={() => openScreen({ screenId: "projects" })} />;
}

export default function contribute(client: PluginClientContext) {
  client.addCommandCenterItem({ id: "appoint-leader", title: "设为 Docket 项目 leader", icon: "UserCheck", context: "agent",
    onSelect: ({ agent, openScreen }) => openScreen({ screenId: "appoint-leader", params: { agentId: agent.id, title: agent.title ?? "" } }),
  });
  client.addScreen({ id: "appoint-leader", title: "设为 Docket 项目 leader", Component: AppointLeader });
  client.addSettingsScreen({ id: "data", title: "数据目录", icon: "Folder", Component: DataSettings });
  const openProjectItem = (key: string) => client.openScreen({ screenId: "projects", params: { item: key } });
  client.addScreen({ id: "items", title: "Docket", Component: props => <ItemsScreen {...props} openProjectItem={openProjectItem} /> });
  client.addWorkspacePanel({ id: "items", title: "Docket", icon: "ListChecks", locations: ["explorer"], Component: props => <ItemsPanel {...props} openProjectItem={openProjectItem} /> });
  client.addSidebarHeaderItem({ id: "items", title: "Docket", Component: ItemsLink });
  client.addScreen({ id: "projects", title: "项目进展", Component: ProjectsScreen });
  client.addSidebarHeaderItem({ id: "projects", title: "项目进展", Component: ProjectsLink });
  return () => {};
}
