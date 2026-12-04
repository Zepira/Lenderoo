import { useCallback, useState } from "react";
import { Alert, Platform } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { blockUser } from "@/lib/services/safety";
import { blockConfirmMessage } from "@/lib/safety";
import { queryKeys } from "lib/query-client";
import * as toast from "@/lib/toast";

function confirmBlock(name: string, hasOpenLoans: boolean): Promise<boolean> {
  const msg = blockConfirmMessage(name, hasOpenLoans);
  if (Platform.OS === "web") return Promise.resolve(confirm(msg));
  return new Promise((resolve) =>
    Alert.alert(`Block ${name}?`, msg, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Block", style: "destructive", onPress: () => resolve(true) },
    ]),
  );
}

/**
 * Block someone after confirming (migration 055), then refresh everything
 * that showed them: friends, their items, requests, groups.
 * Resolves true if they were blocked.
 */
export function useBlockUser() {
  const queryClient = useQueryClient();
  const [blocking, setBlocking] = useState(false);

  const block = useCallback(
    async (user: { id: string; name: string }, opts: { hasOpenLoans?: boolean; confirm?: boolean } = {}) => {
      if (opts.confirm !== false && !(await confirmBlock(user.name, !!opts.hasOpenLoans))) return false;
      setBlocking(true);
      try {
        await blockUser(user.id);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.friends.all }),
          queryClient.invalidateQueries({ queryKey: queryKeys.items.all }),
          queryClient.invalidateQueries({ queryKey: queryKeys.groups.all }),
          queryClient.invalidateQueries({ queryKey: ["borrow-requests"] }),
          queryClient.invalidateQueries({ queryKey: ["blocked-users"] }),
        ]);
        toast.success(`Blocked ${user.name}`);
        return true;
      } catch (e: any) {
        toast.error(e?.message || "Couldn't block them. Try again.");
        return false;
      } finally {
        setBlocking(false);
      }
    },
    [queryClient],
  );

  return { block, blocking };
}
