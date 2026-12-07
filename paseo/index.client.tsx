import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { ItemsPanel, ItemsScreen } from "./client/items";

function ItemsLink({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="ListChecks"
      active={currentScreen?.screenId === "items"}
      onPress={() => openScreen({ screenId: "items" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "items", title: "Docket", Component: ItemsScreen });
  client.addWorkspacePanel({ id: "items", title: "Docket", icon: "ListChecks", locations: ["explorer"], Component: ItemsPanel });
  client.addSidebarHeaderItem({ id: "items", title: "Docket", Component: ItemsLink });
  return () => {};
}
