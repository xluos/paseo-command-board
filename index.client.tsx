import type { PluginClientContext } from "@getpaseo/plugin/client";
import { CommandBoardScreen } from "./client/board-screen";
import { CommandBoardSidebarItem } from "./client/sidebar-item";

export default function contribute(client: PluginClientContext) {
  const removeScreen = client.addScreen({
    id: "board",
    title: "工作台看板",
    Component: CommandBoardScreen,
  });

  const removeSidebar = client.addSidebarHeaderItem({
    id: "board",
    title: "工作台看板",
    Component: CommandBoardSidebarItem,
  });

  const removeCommand = client.addCommandCenterItem({
    id: "open-command-board",
    title: "打开工作台看板",
    icon: "LayoutGrid",
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "board" });
    },
  });

  return () => {
    removeCommand();
    removeSidebar();
    removeScreen();
  };
}
