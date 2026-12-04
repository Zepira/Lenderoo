import { useTabBarSpace } from "@/hooks/useTabBarSpace";
import { useState } from "react";
import {
  View,
  ScrollView,
  Image,
  Pressable,
  Alert,
  Platform,
  ActivityIndicator,
  Linking,
} from "react-native";
import * as Application from "expo-application";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import {
  User,
  Lock,
  Users,
  Eye,
  Ban,
  Bell,
  LogOut,
  Camera,
  Sun,
  Moon,
  Monitor,
  Trash2,
  Mail,
  Shield,
  FileText,
  MessageSquare,
  Heart,
  RotateCcw,
} from "lucide-react-native";
import * as WebBrowser from "expo-web-browser";
import { Text } from "@/components/ui/text";
import {
  PageTitle,
  SectionHeading,
  BodyStrong,
  Caption,
} from "@/components/ui/typography";
import { useAuth } from "@/contexts/AuthContext";
import { useThemeContext } from "@/contexts/ThemeContext";
import { THEME } from "@/lib/theme";
import {
  SettingsItem,
  SectionHeader,
} from "@/components/settings/SettingsItem";
import * as toast from "@/lib/toast";
import { APP_INFO, FEATURES } from "@/lib/constants";
import { useRemoveAds } from "hooks/useRemoveAds";
import { useAds } from "@/contexts/AdsContext";
import { AvatarPickerModal } from "@/components/AvatarPickerModal";
import { FeedbackModal } from "@/components/FeedbackModal";
import { resolveAvatarSource, uploadAvatarImage } from "@/lib/services/avatar";
import { deleteAccount } from "@/lib/services/account";
import { BorrowRequestsSection } from "@/components/BorrowRequestsSection";
import { readableColumn } from "@/lib/layout";
import { ItemCard } from "@/components/ItemCard";
import {
  useIncomingBorrowRequests,
  useApproveBorrowRequest,
  useDenyBorrowRequest,
  usePendingHandoffs,
} from "@/hooks";

const confirmAsync = (title: string, message: string): Promise<boolean> => {
  if (Platform.OS === "web") {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "OK", style: "destructive", onPress: () => resolve(true) },
    ]);
  });
};

export default function SettingsScreen() {
  const bottomSpace = useTabBarSpace({ banner: false });
  const { appUser, user, signOut, updateProfile } = useAuth();
  const { themeMode, setThemeMode, activeTheme } = useThemeContext();
  const isDark = activeTheme === "dark";
  const theme = isDark ? THEME.dark : THEME.light;
  const [signingOut, setSigningOut] = useState(false);
  const [feedbackVisible, setFeedbackVisible] = useState(false);
  const removeAds = useRemoveAds();
  const { showBanner } = useAds();
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [avatarModalVisible, setAvatarModalVisible] = useState(false);
  const [updatingAvatar, setUpdatingAvatar] = useState(false);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);

  const { requests: incomingRequests } = useIncomingBorrowRequests();
  const { approve } = useApproveBorrowRequest();
  const { deny } = useDenyBorrowRequest();
  const { items: pendingHandoffs, refresh: refreshPendingHandoffs } =
    usePendingHandoffs();

  const handleApproveRequest = async (requestId: string) => {
    try {
      setProcessingRequestId(requestId);
      await approve(requestId);
      toast.success("Request approved");
    } catch (error: any) {
      toast.error(error?.message || "Failed to approve request");
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleDenyRequest = async (requestId: string) => {
    try {
      setProcessingRequestId(requestId);
      await deny(requestId);
      toast.success("Request denied");
    } catch (error: any) {
      toast.error(error?.message || "Failed to deny request");
    } finally {
      setProcessingRequestId(null);
    }
  };

  const firstName = appUser?.name?.split(" ")[0] ?? "";
  const lastName = appUser?.name?.split(" ").slice(1).join(" ") ?? "";
  const displayName = lastName
    ? `${firstName} ${lastName[0]}.`
    : (appUser?.name ?? "Profile");

  const handleSignOut = async () => {
    const confirmed = await confirmAsync(
      "Sign Out",
      "Are you sure you want to sign out?",
    );
    if (!confirmed) return;
    try {
      setSigningOut(true);
      await signOut();
    } catch (error: any) {
      toast.error(error?.message || "Failed to sign out");
    } finally {
      setSigningOut(false);
    }
  };

  const handleDeleteAccount = async () => {
    const message =
      "This permanently deletes your name, email, phone number, profile photo, every item in your library with its photos, your friends, requests and favourites. Anything you're lending or borrowing is marked returned first. Friends keep their record of things they lent you, shown as \"Deleted User\". This cannot be undone.";
    const confirmed =
      Platform.OS === "web"
        ? window.confirm(`Delete Account?\n\n${message}`)
        : await new Promise<boolean>((resolve) => {
            Alert.alert("Delete Account?", message, [
              { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
              {
                text: "Delete Account",
                style: "destructive",
                onPress: () => resolve(true),
              },
            ]);
          });
    if (!confirmed) return;

    try {
      setDeletingAccount(true);
      await deleteAccount();
      await signOut();
    } catch (error: any) {
      toast.error(error?.message || "Failed to delete account");
      setDeletingAccount(false);
    }
  };

  const handleSelectPreset = async (presetUrl: string) => {
    try {
      setUpdatingAvatar(true);
      await updateProfile({ avatarUrl: presetUrl });
      setAvatarModalVisible(false);
      toast.success("Avatar updated");
    } catch {
      toast.error("Failed to update avatar");
    } finally {
      setUpdatingAvatar(false);
    }
  };

  const handleSelectImage = async (uri: string) => {
    if (!user) return;
    try {
      setUpdatingAvatar(true);
      const url = await uploadAvatarImage(user.id, uri);
      await updateProfile({ avatarUrl: url });
      setAvatarModalVisible(false);
      toast.success("Avatar updated");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to upload photo");
    } finally {
      setUpdatingAvatar(false);
    }
  };

  const THEME_OPTIONS = [
    { mode: "light" as const, icon: Sun, label: "Light" },
    { mode: "dark" as const, icon: Moon, label: "Dark" },
    { mode: "system" as const, icon: Monitor, label: "System" },
  ];

  return (
    <View
      style={{ flex: 1, backgroundColor: isDark ? theme.muted : "#F3F4F6" }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: bottomSpace }}
      >
        {/* Header card */}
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
          <SafeAreaView
            edges={["top"]}
            style={{ backgroundColor: "transparent" }}
          >
            <View
              style={{
                paddingHorizontal: 24,
                paddingTop: 16,
                paddingBottom: 32,
              }}
            >
              <PageTitle className="mb-8">Settings</PageTitle>

              {/* Profile */}
              <View style={{ alignItems: "center" }}>
                <View style={{ position: "relative", marginBottom: 16 }}>
                  <View
                    style={{
                      width: 96,
                      height: 96,
                      borderRadius: 32,
                      overflow: "hidden",
                      borderWidth: 3,
                      borderColor: THEME.light.primary + "33",
                      backgroundColor: theme.muted,
                    }}
                  >
                    {(() => {
                      const src = resolveAvatarSource(appUser?.avatarUrl);
                      return src ? (
                        <Image
                          source={src}
                          style={{ width: "100%", height: "100%" }}
                          resizeMode="cover"
                        />
                      ) : (
                        <View
                          style={{
                            flex: 1,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: THEME.light.primary + "22",
                          }}
                        >
                          <BodyStrong
                            className="text-primary-ink"
                            style={{ fontSize: 32, lineHeight: 42 }}
                          >
                            {(appUser?.name?.[0] ?? "?").toUpperCase()}
                          </BodyStrong>
                        </View>
                      );
                    })()}
                  </View>

                  {/* Camera button */}
                  <Pressable
                    onPress={() => setAvatarModalVisible(true)}
                    style={{
                      position: "absolute",
                      bottom: 0,
                      right: -4,
                      width: 32,
                      height: 32,
                      borderRadius: 10,
                      backgroundColor: THEME.light.primaryStrong,
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 2,
                      borderColor: theme.card,
                      elevation: 4,
                      shadowColor: THEME.light.primaryStrong,
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: 0.4,
                      shadowRadius: 4,
                    }}
                  >
                    {updatingAvatar ? (
                      <ActivityIndicator size="small" color="white" />
                    ) : (
                      <Camera size={15} color="white" />
                    )}
                  </Pressable>
                </View>

                <SectionHeading>{displayName}</SectionHeading>
                <Caption style={{ marginTop: 2 }}>{appUser?.email}</Caption>
              </View>
            </View>
          </SafeAreaView>
        </View>

        <View style={[{ paddingHorizontal: 24, gap: 8 }, readableColumn]}>
          {/* Awaiting your confirmation — pickup/return handoffs where you're
              the one who needs to tap Confirm before anything changes. */}
          {pendingHandoffs.length > 0 && (
            <View style={{ gap: 12, paddingTop: 4 }}>
              <SectionHeading>
                Awaiting Your Confirmation ({pendingHandoffs.length})
              </SectionHeading>
              <View
                style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}
              >
                {pendingHandoffs.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    onChanged={refreshPendingHandoffs}
                  />
                ))}
              </View>
            </View>
          )}

          {/* Pending notifications — surfaced here since the top banner is
              easy to miss or dismiss, especially with multiple requests. */}
          {incomingRequests.length > 0 && (
            <BorrowRequestsSection
              requests={incomingRequests}
              onApprove={handleApproveRequest}
              onDeny={handleDenyRequest}
              processingId={processingRequestId || undefined}
            />
          )}

          {/* Account */}
          <SectionHeader title="Account" />
          <View
            style={{
              backgroundColor: theme.card,
              borderRadius: 24,
              overflow: "hidden",
              borderWidth: 1,
              borderColor: theme.border,
            }}
          >
            <SettingsItem
              icon={<Users size={20} color={THEME.light.primary} />}
              label="My Friends"
              onPress={() => router.push("/(tabs)/friends" as any)}
            />
            <SettingsItem
              icon={<Eye size={20} color={THEME.light.primary} />}
              label="Friend Groups & Visibility"
              onPress={() => router.push("/friend-groups" as any)}
            />
            <SettingsItem
              icon={<Ban size={20} color={THEME.light.primary} />}
              label="Blocked people"
              onPress={() => router.push("/blocked-users" as any)}
            />
            <SettingsItem
              icon={<User size={20} color={THEME.light.primary} />}
              label="Profile"
              onPress={() => router.push("/profile" as any)}
              isLast
            />
          </View>

          {/* Preferences */}
          <SectionHeader title="Preferences" />
          <View
            style={{
              backgroundColor: theme.card,
              borderRadius: 24,
              overflow: "hidden",
              borderWidth: 1,
              borderColor: theme.border,
            }}
          >
            <SettingsItem
              icon={<Bell size={20} color={theme.secondaryInk} />}
              label="Notifications"
              badge={{ text: "Coming Soon", color: theme.secondaryInk }}
              onPress={() => {}}
              isLast
            />
          </View>

          {/* Appearance — always-visible theme picker */}
          <View
            style={{
              backgroundColor: theme.card,
              borderRadius: 24,
              padding: 16,
              borderWidth: 1,
              borderColor: theme.border,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View className="w-10 h-10 bg-muted rounded-xl items-center justify-center">
                {themeMode === "dark"
                  ? <Moon size={20} color={theme.secondaryInk} />
                  : themeMode === "light"
                  ? <Sun size={20} color={theme.secondaryInk} />
                  : <Monitor size={20} color={theme.secondaryInk} />}
              </View>
              <Text className="font-sans-medium text-foreground" style={{ fontSize: 15 }}>
                Appearance
              </Text>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {THEME_OPTIONS.map(({ mode, icon: Icon, label }) => {
                const active = themeMode === mode;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => setThemeMode(mode)}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      borderRadius: 14,
                      alignItems: "center",
                      backgroundColor: active ? THEME.light.primaryStrong : theme.muted,
                      gap: 4,
                    }}
                  >
                    <Icon size={16} color={active ? "white" : theme.mutedForeground} />
                    <Text
                      className="font-sans-bold"
                      style={{ fontSize: 11, color: active ? "white" : theme.mutedForeground }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Remove ads (docs/ADS-PLAN.md §3) — hidden until purchases are set up */}
          {FEATURES.ENABLE_REMOVE_ADS && (
            <>
              <SectionHeader title="Support Lenderoo" />
              <View
                style={{
                  backgroundColor: theme.card,
                  borderRadius: 24,
                  overflow: "hidden",
                  borderWidth: 1,
                  borderColor: theme.border,
                }}
              >
                {showBanner && (
                  <SettingsItem
                    icon={<Heart size={20} color={THEME.light.primary} />}
                    label={removeAds.busy ? "Working…" : "Remove ads"}
                    onPress={removeAds.buy}
                  />
                )}
                <SettingsItem
                  icon={<RotateCcw size={20} color={THEME.light.primary} />}
                  label="Restore purchases"
                  onPress={removeAds.restore}
                  isLast
                />
              </View>
            </>
          )}

          {/* Support */}
          <SectionHeader title="Support" />
          <View
            style={{
              backgroundColor: theme.card,
              borderRadius: 24,
              overflow: "hidden",
              borderWidth: 1,
              borderColor: theme.border,
            }}
          >
            <SettingsItem
              icon={<MessageSquare size={20} color={THEME.light.primary} />}
              label="Send Feedback"
              onPress={() => setFeedbackVisible(true)}
            />
            <SettingsItem
              icon={<Mail size={20} color={THEME.light.primary} />}
              label="Contact Support"
              onPress={() =>
                Linking.openURL(
                  `mailto:${APP_INFO.SUPPORT_EMAIL}?subject=${encodeURIComponent("Lenderoo support")}`,
                ).catch(() =>
                  toast.error(`Email us at ${APP_INFO.SUPPORT_EMAIL}`),
                )
              }
            />
            <SettingsItem
              icon={<Shield size={20} color={THEME.light.primary} />}
              label="Privacy Policy"
              onPress={() => WebBrowser.openBrowserAsync(APP_INFO.PRIVACY_POLICY_URL)}
            />
            <SettingsItem
              icon={<FileText size={20} color={THEME.light.primary} />}
              label="Terms of Use"
              onPress={() => WebBrowser.openBrowserAsync(APP_INFO.TERMS_OF_SERVICE_URL)}
            />
            <SettingsItem
              icon={<Trash2 size={20} color={THEME.light.destructive} />}
              label={deletingAccount ? "Deleting…" : "Delete Account"}
              onPress={deletingAccount ? () => {} : handleDeleteAccount}
            />
            <SettingsItem
              icon={<LogOut size={20} color={THEME.light.destructive} />}
              label={signingOut ? "Signing out…" : "Sign Out"}
              onPress={handleSignOut}
              isLast
            />
          </View>
          {/* Version */}
          <Caption
            style={{ textAlign: "center", marginTop: 8, color: theme.mutedForeground }}
          >
            Lenderoo v{Application.nativeApplicationVersion ?? "—"}
            {Application.nativeBuildVersion ? ` (${Application.nativeBuildVersion})` : ""}
          </Caption>
        </View>
      </ScrollView>

      <FeedbackModal visible={feedbackVisible} onClose={() => setFeedbackVisible(false)} />
      <AvatarPickerModal
        visible={avatarModalVisible}
        onClose={() => !updatingAvatar && setAvatarModalVisible(false)}
        onSelectPreset={handleSelectPreset}
        onSelectImage={handleSelectImage}
        uploading={updatingAvatar}
      />
    </View>
  );
}
