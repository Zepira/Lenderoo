import { useState } from "react";
import { ActivityIndicator, Alert, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban } from "lucide-react-native";
import { Pressable } from "@/components/ui/pressable";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { PageTitle, Caption, BodyStrong } from "@/components/ui/typography";
import { useThemeContext } from "@/contexts/ThemeContext";
import { useBottomSpace } from "@/hooks/useTabBarSpace";
import { getBlockedUsers, unblockUser, type BlockedUser } from "@/lib/services/safety";
import { resolveAvatarSource } from "@/lib/services/avatar";
import { getInitials } from "@/lib/utils";
import { THEME } from "@/lib/theme";
import * as toast from "@/lib/toast";

/**
 * Settings → Blocked people (migration 055). Only the blocker sees this list;
 * unblocking lets the person find you again but doesn't restore the friendship.
 */
export default function BlockedUsersScreen() {
  const router = useRouter();
  const bottomSpace = useBottomSpace();
  const queryClient = useQueryClient();
  const { activeTheme } = useThemeContext();
  const isDark = activeTheme === "dark";
  const theme = isDark ? THEME.dark : THEME.light;
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data: blocked = [], isLoading } = useQuery({
    queryKey: ["blocked-users"],
    queryFn: getBlockedUsers,
  });

  const confirmUnblock = (u: BlockedUser) =>
    Platform.OS === "web"
      ? Promise.resolve(confirm(`Unblock ${u.name}?`))
      : new Promise<boolean>((resolve) =>
          Alert.alert(
            `Unblock ${u.name}?`,
            "They'll be able to find you and send you a friend request again. You won't become friends unless you accept one.",
            [
              { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
              { text: "Unblock", onPress: () => resolve(true) },
            ],
          ),
        );

  const handleUnblock = async (u: BlockedUser) => {
    if (!(await confirmUnblock(u))) return;
    setBusyId(u.id);
    try {
      await unblockUser(u.id);
      await queryClient.invalidateQueries({ queryKey: ["blocked-users"] });
      toast.success(`Unblocked ${u.name}`);
    } catch (e: any) {
      toast.error(e?.message || "Couldn't unblock them. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: isDark ? theme.muted : "#F3F4F6" }}>
      <View
        style={{
          backgroundColor: theme.card,
          borderBottomLeftRadius: 40,
          borderBottomRightRadius: 40,
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.06,
          shadowRadius: 12,
          elevation: 4,
          marginBottom: 24,
        }}
      >
        <SafeAreaView edges={["top"]} style={{ backgroundColor: "transparent" }}>
          <View style={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 28, gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
              <Pressable
                onPress={() => router.back()}
                accessibilityLabel="Back"
                style={({ pressed }) => ({
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  backgroundColor: isDark ? theme.muted : "#F3F4F6",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <ArrowLeft size={22} color={theme.mutedForeground} />
              </Pressable>
              <PageTitle>Blocked people</PageTitle>
            </View>
            <Caption style={{ color: theme.mutedForeground }}>
              People you've blocked can't find you, see your things or send you requests. They aren't told.
            </Caption>
          </View>
        </SafeAreaView>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: bottomSpace, gap: 10 }}>
        {isLoading ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : blocked.length === 0 ? (
          <View
            style={{
              backgroundColor: theme.card,
              borderRadius: 24,
              padding: 32,
              alignItems: "center",
              gap: 12,
              borderWidth: 1,
              borderColor: theme.border,
            }}
          >
            <Ban size={28} color={theme.mutedForeground} />
            <Caption className="text-center">You haven't blocked anyone.</Caption>
          </View>
        ) : (
          blocked.map((u) => {
            const src = resolveAvatarSource(u.avatarUrl);
            return (
              <View
                key={u.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  padding: 14,
                  borderRadius: 20,
                  backgroundColor: theme.card,
                  borderWidth: 1,
                  borderColor: theme.border,
                }}
              >
                <Avatar alt={u.name} className="size-11">
                  {src ? <AvatarImage source={src} /> : null}
                  <AvatarFallback>
                    <Caption>{getInitials(u.name)}</Caption>
                  </AvatarFallback>
                </Avatar>
                <BodyStrong style={{ flex: 1 }} numberOfLines={1}>
                  {u.name}
                </BodyStrong>
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => handleUnblock(u)}
                  disabled={busyId === u.id}
                  accessibilityLabel={`Unblock ${u.name}`}
                >
                  <Text>{busyId === u.id ? "…" : "Unblock"}</Text>
                </Button>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
