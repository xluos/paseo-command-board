import { useSubscription, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { boardWatch } from "../shared/contracts";

export function CommandBoardSidebarItem({
  currentScreen,
  openScreen,
  theme,
}: PluginSidebarItemProps) {
  const [badgeTotal, setBadgeTotal] = useState(0);

  useSubscription(boardWatch, {}, (snapshot) => {
    setBadgeTotal(snapshot.counts.badgeTotal);
  });

  const styles = useMemo(
    () =>
      StyleSheet.create({
        badge: {
          minWidth: 18,
          height: 18,
          borderRadius: 9,
          paddingHorizontal: 5,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.accent,
        },
        badgeText: {
          color: theme.colors.accentForeground,
          fontSize: 11,
          fontWeight: "600",
        },
      }),
    [theme],
  );

  return (
    <SidebarRow
      icon="LayoutGrid"
      label="工作台看板"
      active={currentScreen?.screenId === "board"}
      onPress={() => openScreen({ screenId: "board" })}
      trailing={
        badgeTotal > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {badgeTotal > 99 ? "99+" : String(badgeTotal)}
            </Text>
          </View>
        ) : undefined
      }
    />
  );
}
