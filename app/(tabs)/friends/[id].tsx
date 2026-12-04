import { useTabBarSpace } from "@/hooks/useTabBarSpace";
import { useState, useEffect, useCallback } from "react";
import {
  useLocalSearchParams,
  useRouter,
  useNavigation,
  useFocusEffect,
} from "expo-router";
import {
  ScrollView,
  View,
  Image,
  Alert,
  Platform,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { Pressable } from "@/components/ui/pressable";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowLeft,
  Trash2,
  MoreHorizontal,
  Ban,
  Flag,
  History,
  Package,
  CheckCircle2,
} from "lucide-react-native";
import { ItemCard } from "@/components/ItemCard";
import { ActionMenu } from "@/components/ActionMenu";
import { ReportModal } from "@/components/ReportModal";
import { useBlockUser } from "@/hooks/useBlockUser";
import type { ReportTarget } from "@/lib/safety";
import { Text } from "@/components/ui/text";
import { resolveAvatarSource } from "@/lib/services/avatar";
import {
  getInitials,
  calculateItemStatus,
  sortFavouritesFirst,
  sortByPendingActionThenFavourite,
} from "lib/utils";
import type { Item } from "lib/types";
import { useAuth } from "@/contexts/AuthContext";
import {
  getFriendUserById,
  getItemsBorrowedByFriend,
  getItemsOwnedByFriend,
  removeFriend,
  type FriendUser,
} from "@/lib/services/friends";
import { getMyBorrowRequestForItem } from "@/lib/services/borrow-requests";
import {
  subscribeToItemAvailability,
  unsubscribeFromItemAvailability,
  getMyAvailabilitySubscriptionsForItems,
} from "@/lib/services/availability";
import { getHistoryByFriend } from "@/lib/services/database";
import { getMyFavouriteItemIds, setItemFavourite } from "@/lib/services/favourites";

import type {
  BorrowRequest,
  BorrowRequestWithDetails,
  ItemAvailabilitySubscription,
} from "@/lib/types";
import * as toast from "@/lib/toast";
import { supabase } from "@/lib/supabase";
import { screenChannel, subscribeLogged } from "@/lib/realtime";
import { THEME } from "@/lib/theme";
import { FriendGroupChips } from "@/components/FriendGroupChips";
import { ItemFilterBar } from "@/components/ItemFilterBar";
import { useItemFilters } from "@/hooks/useItemFilters";
import { useThemeContext } from "@/contexts/ThemeContext";
import {
  PageTitle,
  SectionHeading,
  StatDisplay,
  BodyStrong,
  LabelStrong,
  Caption,
  TinyLabel,
} from "@/components/ui/typography";

// ── Tab type ──────────────────────────────────────────────────────────────────
type Tab = "library" | "borrowing" | "history";

// ── DB conversion ─────────────────────────────────────────────────────────────
function convertItemFromDb(data: any): Item {
  return {
    id: data.id,
    userId: data.user_id,
    name: data.name,
    description: data.description,
    category: data.category,
    images: data.images,
    borrowedBy: data.borrowed_by,
    borrowedDate: data.borrowed_date ? new Date(data.borrowed_date) : undefined,
    dueDate: data.due_date ? new Date(data.due_date) : undefined,
    returnedDate: data.returned_date ? new Date(data.returned_date) : undefined,
    notes: data.notes,
    metadata: data.metadata,
    isUnavailable: data.is_unavailable ?? false,
    pendingRecipientId: data.pending_recipient_id ?? undefined,
    pendingSince: data.pending_since ? new Date(data.pending_since) : undefined,
    maxBorrowDays: data.max_borrow_days ?? undefined,
    dueSoonRemindedAt: data.due_soon_reminded_at ? new Date(data.due_soon_reminded_at) : undefined,
    createdAt: new Date(data.created_at),
    updatedAt: new Date(data.updated_at),
  };
}

// ── Screen ────────────────────────────────────────────────────────────────────
export default function FriendDetailScreen() {
  const bottomSpace = useTabBarSpace();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  const { activeTheme } = useThemeContext();
  const isDark = activeTheme === "dark";
  const theme = isDark ? THEME.dark : THEME.light;
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<Tab>("library");
  const [friend, setFriend] = useState<FriendUser | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [ownedItems, setOwnedItems] = useState<Item[]>([]);
  const [borrowRequests, setBorrowRequests] = useState<
    Map<string, BorrowRequest>
  >(new Map());
  const [loading, setLoading] = useState(true);
  const [ownedItemsLoading, setOwnedItemsLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [requestingItemId, setRequestingItemId] = useState<string | null>(null);
  const [subscriptions, setSubscriptions] = useState<
    Map<string, ItemAvailabilitySubscription>
  >(new Map());
  const [historyItems, setHistoryItems] = useState<Item[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [favouriteIds, setFavouriteIds] = useState<Set<string>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const { block } = useBlockUser();

  // Load friend
  useEffect(() => {
    async function loadFriend() {
      if (!id) return;
      try {
        setLoading(true);
        const data = await getFriendUserById(id);
        if (!data) {
          router.back();
          return;
        }
        setFriend(data);
      } catch {
        toast.error("Failed to load friend details");
      } finally {
        setLoading(false);
      }
    }
    loadFriend();
  }, [id, router, navigation]);

  // Load items borrowed by friend (from me)
  const loadBorrowedItems = useCallback(async () => {
    if (!id) return;
    try {
      const data = await getItemsBorrowedByFriend(id);
      setItems(data.map(convertItemFromDb));
    } catch {}
  }, [id]);

  useEffect(() => {
    loadBorrowedItems();
    if (!id) return;
    const ch = subscribeLogged(
      screenChannel(`friend-${id}-borrowed-items`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "items" },
          loadBorrowedItems,
        ),
      `friend-${id}-borrowed-items`,
    );
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id, loadBorrowedItems]);

  // Load items owned by friend (extracted to component scope so ItemCard's onChanged can call it)
  const loadOwnedItems = useCallback(async () => {
    if (!id) return;
    try {
      setOwnedItemsLoading(true);
      const data = await getItemsOwnedByFriend(id);
      const converted = data.map(convertItemFromDb);
      setOwnedItems(converted);
      // For each item, fetch the current user's own active request directly
      // from borrow_requests (not the view) to avoid any RLS/view edge cases.
      const map = new Map<string, BorrowRequest>();
      await Promise.all(
        converted.map(async (item) => {
          try {
            const req = await getMyBorrowRequestForItem(item.id);
            if (req) map.set(item.id, req);
          } catch {}
        }),
      );
      setBorrowRequests(map);
      const subs = await getMyAvailabilitySubscriptionsForItems(
        converted.map((i) => i.id),
      );
      setSubscriptions(subs);
    } catch {
    } finally {
      setOwnedItemsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadOwnedItems();
    if (!id) return;
    const ich = subscribeLogged(
      screenChannel(`friend-${id}-owned-items`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "items" },
          loadOwnedItems,
        ),
      `friend-${id}-owned-items`,
    );
    const rch = subscribeLogged(
      screenChannel(`friend-${id}-borrow-requests`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "borrow_requests" },
          loadOwnedItems,
        ),
      `friend-${id}-borrow-requests`,
    );
    return () => {
      supabase.removeChannel(ich);
      supabase.removeChannel(rch);
    };
  }, [id, loadOwnedItems]);

  // Load borrow history for this friend (items I own that they have previously returned)
  const loadHistory = useCallback(async () => {
    if (!id) return;
    try {
      setHistoryLoading(true);
      const history = await getHistoryByFriend(id);
      const itemIds = [...new Set(history.map((h) => h.itemId))];
      if (itemIds.length === 0) {
        setHistoryItems([]);
        return;
      }
      const { data } = await supabase
        .from("items")
        .select("*")
        .in("id", itemIds);
      setHistoryItems((data || []).map(convertItemFromDb));
    } catch {
    } finally {
      setHistoryLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadHistory();
    if (!id) return;
    const hch = subscribeLogged(
      screenChannel(`friend-${id}-history`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "borrow_history" },
          loadHistory,
        ),
      `friend-${id}-history`,
    );
    return () => {
      supabase.removeChannel(hch);
    };
  }, [id, loadHistory]);

  // Refresh whenever this screen comes back into focus
  useFocusEffect(
    useCallback(() => {
      loadOwnedItems();
      loadHistory();
    }, [loadOwnedItems, loadHistory]),
  );

  // Refresh the current user's favourites whenever the loaded item lists change
  // Keyed on the item ids (a string), not the lists: the lists can be new
  // arrays on every render, which re-ran this effect, refetched, set state,
  // re-rendered and looped forever (~12 requests/s while idle).
  const favouriteIdsKey = [...items, ...ownedItems, ...historyItems]
    .map((i) => i.id)
    .join(",");
  useEffect(() => {
    if (!favouriteIdsKey) return;
    getMyFavouriteItemIds(favouriteIdsKey.split(",")).then(setFavouriteIds);
  }, [favouriteIdsKey]);

  const withFavourite = (list: Item[]) =>
    list.map((i) => ({ ...i, isFavourite: favouriteIds.has(i.id) }));

  // "Borrowing" tab — items I own that this friend holds. I'm the owner
  // here, so waiting-on-me (confirm return) sorts ahead of waiting-on-them.
  const activeItems = sortByPendingActionThenFavourite(
    withFavourite(items.filter((i) => !i.returnedDate)),
    user?.id,
  );
  // "Library" tab — this friend's items. I'm a prospective/queued borrower,
  // so a ready-to-confirm pickup sorts ahead of everything else.
  // Category chips and sort first; then pending pickups and favourites float to the top.
  const libraryFilters = useItemFilters(ownedItems);
  const sortedOwnedItems = sortByPendingActionThenFavourite(
    withFavourite(libraryFilters.filtered),
    user?.id,
  );
  const sortedHistoryItems = sortFavouritesFirst(withFavourite(historyItems));

  const handleToggleFavourite = async (item: Item) => {
    const next = !favouriteIds.has(item.id);
    setFavouriteIds((prev) => {
      const set = new Set(prev);
      next ? set.add(item.id) : set.delete(item.id);
      return set;
    });
    try {
      await setItemFavourite(item.id, next);
    } catch (e: any) {
      setFavouriteIds((prev) => {
        const set = new Set(prev);
        next ? set.delete(item.id) : set.add(item.id);
        return set;
      });
      toast.error(e?.message || "Failed to update favourite");
    }
  };

  // Things lent either way are kept through a block so they can be returned.
  const hasOpenLoans =
    activeItems.length > 0 || ownedItems.some((i) => i.borrowedBy === user?.id);

  const handleBlock = async () => {
    if (!friend) return;
    if (await block({ id: friend.id, name: friend.name }, { hasOpenLoans })) router.back();
  };

  const handleDelete = async () => {
    if (!friend) return;
    if (activeItems.length > 0) {
      const msg = `Cannot remove ${friend.name} — they still have ${activeItems.length} unreturned item${activeItems.length !== 1 ? "s" : ""}.`;
      Platform.OS === "web"
        ? alert(msg)
        : Alert.alert("Cannot Remove", msg, [{ text: "OK" }]);
      return;
    }
    const msg = `Remove ${friend.name} from your friends? This cannot be undone.`;
    const confirmed = await (Platform.OS === "web"
      ? Promise.resolve(confirm(msg))
      : new Promise<boolean>((res) =>
          Alert.alert("Remove Friend", msg, [
            { text: "Cancel", style: "cancel", onPress: () => res(false) },
            { text: "Remove", style: "destructive", onPress: () => res(true) },
          ]),
        ));
    if (!confirmed) return;
    try {
      setDeleting(true);
      await removeFriend(friend.id);
      toast.success(`Removed ${friend.name}`);
      router.back();
    } catch {
      toast.error("Failed to remove friend");
    } finally {
      setDeleting(false);
    }
  };

  const handleRefresh = useCallback(() => {
    loadBorrowedItems();
    loadOwnedItems();
    loadHistory();
  }, [loadBorrowedItems, loadOwnedItems, loadHistory]);

  const handleNotify = async (item: Item) => {
    const existing = subscriptions.get(item.id);
    try {
      setRequestingItemId(item.id);
      if (existing) {
        await unsubscribeFromItemAvailability(existing.id);
        setSubscriptions((prev) => {
          const m = new Map(prev);
          m.delete(item.id);
          return m;
        });
        toast.success("Notification cancelled");
      } else {
        const sub = await subscribeToItemAvailability(item.id);
        setSubscriptions((prev) => new Map(prev).set(item.id, sub));
        toast.success("We'll notify you when it's available");
      }
    } catch (e: any) {
      toast.error(e?.message || "Failed to update notification");
    } finally {
      setRequestingItemId(null);
    }
  };

  // ── Loading state ────────────────────────────────────────────────────────────
  if (loading || !friend) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.background,
        }}
      >
        <ActivityIndicator size="large" color={THEME.light.primary} />
      </View>
    );
  }

  const firstName = friend.name.split(" ")[0];
  const avatarSrc = resolveAvatarSource(friend.avatarUrl);

  const TABS: { key: Tab; label: string; count: number }[] = [
    { key: "library", label: "Library", count: ownedItems.length },
    { key: "borrowing", label: "Borrowed", count: activeItems.length },
    { key: "history", label: "History", count: historyItems.length },
  ];

  return (
    <View
      style={{ flex: 1, backgroundColor: isDark ? theme.muted : "#F3F4F6" }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: bottomSpace }}
        refreshControl={
          <RefreshControl
            refreshing={ownedItemsLoading || historyLoading}
            onRefresh={handleRefresh}
          />
        }
      >
        {/* ── Header card ── */}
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
                paddingBottom: 28,
              }}
            >
              {/* Top row: back + more options */}
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 24,
                }}
              >
                <Pressable
                  onPress={() => router.back()}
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
                <Pressable
                  onPress={() => setMenuOpen(true)}
                  disabled={deleting}
                  accessibilityRole="button"
                  accessibilityLabel={`More options for ${friend?.name ?? "this friend"}`}
                  style={({ pressed }) => ({
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    backgroundColor: isDark ? theme.muted : "#F3F4F6",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed || deleting ? 0.6 : 1,
                  })}
                >
                  <MoreHorizontal size={22} color={theme.mutedForeground} />
                </Pressable>
              </View>

              {/* Avatar + name */}
              <View style={{ alignItems: "center", marginBottom: 24 }}>
                <View
                  style={{
                    width: 96,
                    height: 96,
                    borderRadius: 32,
                    overflow: "hidden",
                    borderWidth: 3,
                    borderColor: THEME.light.primary + "33",
                    backgroundColor: THEME.light.primary + "22",
                    marginBottom: 12,
                  }}
                >
                  {avatarSrc ? (
                    <Image
                      source={avatarSrc}
                      style={{ width: "100%", height: "100%" }}
                      resizeMode="cover"
                    />
                  ) : (
                    <View
                      style={{
                        flex: 1,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <BodyStrong
                        className="text-primary-ink"
                        style={{ fontSize: 32, lineHeight: 42 }}
                      >
                        {getInitials(friend.name)}
                      </BodyStrong>
                    </View>
                  )}
                </View>
                <SectionHeading>{friend.name}</SectionHeading>
              </View>

              {/* Stats row */}
              {(() => {
                const availableCount = ownedItems.filter(
                  (i) => calculateItemStatus(i) === "available",
                ).length;
                const borrowedCount = ownedItems.length - availableCount;
                return (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      gap: 32,
                    }}
                  >
                    <View style={{ alignItems: "center" }}>
                      <StatDisplay className="text-secondary-ink">
                        {ownedItems.length}
                      </StatDisplay>
                      <TinyLabel>Items</TinyLabel>
                    </View>
                    <View style={{ width: 1, backgroundColor: theme.border }} />
                    <View style={{ alignItems: "center" }}>
                      <StatDisplay className="text-primary-ink">
                        {availableCount}
                      </StatDisplay>
                      <TinyLabel>Available</TinyLabel>
                    </View>
                    <View style={{ width: 1, backgroundColor: theme.border }} />
                    <View style={{ alignItems: "center" }}>
                      <StatDisplay className="text-muted-foreground">
                        {borrowedCount}
                      </StatDisplay>
                      <TinyLabel>Borrowed</TinyLabel>
                    </View>
                  </View>
                );
              })()}
            </View>
          </SafeAreaView>
        </View>

        <View style={{ paddingHorizontal: 24, gap: 20 }}>
          {/* ── Your groups (private to you) ── */}
          <FriendGroupChips friendId={friend.id} friendName={friend.name} />

          {/* ── Tab switcher ── */}
          <View
            style={{
              backgroundColor: theme.card,
              borderRadius: 20,
              padding: 6,
              flexDirection: "row",
              gap: 4,
              borderWidth: 1,
              borderColor: theme.border,
            }}
          >
            {TABS.map(({ key, label, count }) => {
              const active = activeTab === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setActiveTab(key)}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 14,
                    alignItems: "center",
                    backgroundColor: active
                      ? THEME.light.primaryStrong
                      : "transparent",
                  }}
                >
                  <TinyLabel
                    style={{ color: active ? "white" : theme.mutedForeground }}
                    className="normal-case tracking-normal"
                  >
                    {label}
                  </TinyLabel>
                  {
                    <TinyLabel
                      style={{
                        color: active
                          ? "rgba(40, 40, 40, 0.7)"
                          : theme.mutedForeground,
                        fontSize: 9,
                      }}
                    >
                      {count}
                    </TinyLabel>
                  }
                </Pressable>
              );
            })}
          </View>

          {/* ── Library tab ── */}
          {activeTab === "library" && (
            <View>
              {ownedItemsLoading ? (
                <View style={{ paddingVertical: 40, alignItems: "center" }}>
                  <ActivityIndicator color={THEME.light.primary} />
                </View>
              ) : ownedItems.length === 0 ? (
                <EmptyState
                  icon={<Package size={40} color={theme.mutedForeground} />}
                  message={`${firstName} hasn't added any items yet`}
                />
              ) : (
                <View>
                  <View
                    style={{
                      backgroundColor: theme.card,
                      borderRadius: 12,
                      padding: 10,
                      alignItems: "center",
                      gap: 12,
                      borderWidth: 1,
                      borderColor: theme.border,
                      marginBottom: 10,
                      marginTop: -10,
                    }}
                  >
                    <Caption className="text-center">{`Browse ${firstName}'s library`}</Caption>
                  </View>
                  <View style={{ marginBottom: 12 }}>
                    <ItemFilterBar
                      items={ownedItems}
                      category={libraryFilters.category}
                      sort={libraryFilters.sort}
                      onCategoryChange={libraryFilters.setCategory}
                      onSortChange={libraryFilters.setSort}
                    />
                  </View>
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}
                  >
                    {sortedOwnedItems.map((item) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        request={borrowRequests.get(item.id)}
                        onPress={() => router.push(`/item/${item.id}` as any)}
                        isSubscribed={subscriptions.has(item.id)}
                        onNotify={() => handleNotify(item)}
                        notifyBusy={requestingItemId === item.id}
                        onToggleFavourite={() => handleToggleFavourite(item)}
                        onChanged={loadOwnedItems}
                      />
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}

          {/* ── Borrowing tab ── */}
          {activeTab === "borrowing" && (
            <View>
              {activeItems.length === 0 ? (
                <EmptyState
                  icon={<CheckCircle2 size={40} color={THEME.light.primary} />}
                  message={`${firstName} doesn't have any of your items right now`}
                />
              ) : (
                <View>
                  <View
                    style={{
                      backgroundColor: theme.card,
                      borderRadius: 12,
                      padding: 10,
                      alignItems: "center",
                      gap: 12,
                      borderWidth: 1,
                      borderColor: theme.border,
                      marginBottom: 10,
                      marginTop: -10,
                    }}
                  >
                    <Caption className="text-center">{`See what ${firstName} has borrowed`}</Caption>
                  </View>
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}
                  >
                    {activeItems.map((item) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        onPress={() => router.push(`/item/${item.id}` as any)}
                        onToggleFavourite={() => handleToggleFavourite(item)}
                        onChanged={loadBorrowedItems}
                      />
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}

          {/* ── History tab ── */}
          {activeTab === "history" && (
            <View>
              {historyLoading ? (
                <View style={{ paddingVertical: 40, alignItems: "center" }}>
                  <ActivityIndicator color={THEME.light.primary} />
                </View>
              ) : historyItems.length === 0 ? (
                <EmptyState
                  icon={<History size={40} color={theme.mutedForeground} />}
                  message={`${firstName} hasn't borrowed any of your items yet`}
                />
              ) : (
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}
                >
                  <View>
                    <View
                      style={{
                        backgroundColor: theme.card,
                        borderRadius: 12,
                        padding: 10,
                        alignItems: "center",
                        gap: 12,
                        borderWidth: 1,
                        borderColor: theme.border,
                        marginBottom: 10,
                        marginTop: -10,
                      }}
                    >
                      <Caption className="text-center">{`See ${firstName}'s borrowing history`}</Caption>
                    </View>
                    {sortedHistoryItems.map((item) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        onPress={() => router.push(`/item/${item.id}` as any)}
                        onToggleFavourite={() => handleToggleFavourite(item)}
                      />
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <ActionMenu
        visible={menuOpen}
        title={friend?.name}
        onClose={() => setMenuOpen(false)}
        options={[
          { label: "Remove friend", icon: Trash2, onPress: handleDelete },
          { label: `Block ${friend?.name ?? ""}`.trim(), icon: Ban, destructive: true, onPress: handleBlock },
          {
            label: "Report",
            icon: Flag,
            destructive: true,
            onPress: () => friend && setReportTarget({ kind: "person", userId: friend.id, name: friend.name }),
          },
        ]}
      />
      <ReportModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onBlocked={() => router.back()}
      />
    </View>
  );
}

// ── Small helper ──────────────────────────────────────────────────────────────
function EmptyState({
  icon,
  message,
}: {
  icon: React.ReactNode;
  message: string;
}) {
  const { activeTheme } = useThemeContext();
  const isDark = activeTheme === "dark";
  const theme = isDark ? THEME.dark : THEME.light;
  return (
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
      {icon}
      <Caption className="text-center">{message}</Caption>
    </View>
  );
}
