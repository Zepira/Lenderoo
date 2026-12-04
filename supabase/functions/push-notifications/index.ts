import { createClient } from 'jsr:@supabase/supabase-js@2';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

interface WebhookPayload {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  table: string;
  schema: string;
  record: Record<string, unknown>;
  old_record: Record<string, unknown> | null;
}

interface ExpoPushMessage {
  /** Every device the person is signed in on (migration 053). */
  to: string | string[];
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default';
  badge?: number;
}

Deno.serve(async (req) => {
  // Verify the request comes from Supabase (shared webhook secret)
  const secret = req.headers.get('x-webhook-secret');
  if (secret !== Deno.env.get('WEBHOOK_SECRET')) {
    return new Response('Unauthorized', { status: 401 });
  }

  const payload: WebhookPayload = await req.json();

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const messages = await buildMessages(supabase, payload);
  // Local testing only (scripts/check-saved-alerts.mjs): return what would be sent instead of
  // sending it. Never set on the hosted project.
  if (Deno.env.get('PUSH_DRY_RUN') === '1') {
    return Response.json(messages);
  }
  if (messages.length === 0) {
    return new Response('no notification needed', { status: 200 });
  }

  for (const message of messages) {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(message),
    });

    if (!res.ok) continue;

    // Remove invalid/expired tokens returned by Expo (one ticket per device, in order).
    const result = await res.json();
    const tickets = Array.isArray(result.data) ? result.data : [result.data];
    const tos = Array.isArray(message.to) ? message.to : [message.to];
    const dead = tickets
      .map((t: any, j: number) => (t?.details?.error === 'DeviceNotRegistered' ? tos[j] : null))
      .filter(Boolean);
    if (dead.length > 0) await supabase.rpc('forget_push_tokens', { p_tokens: dead });
  }

  return new Response('ok', { status: 200 });
});

// ── Helpers ───────────────────────────────────────────────────────────────────

/** All of a person's device tokens (migration 053), or null if they have none. */
async function getPushToken(
  supabase: ReturnType<typeof createClient>,
  userId: string,
): Promise<string[] | null> {
  const { data } = await supabase.rpc('push_tokens_for', { p_users: [userId] });
  const tokens = [...new Set(((data ?? []) as { token: string }[]).map((r) => r.token).filter(Boolean))];
  return tokens.length > 0 ? tokens : null;
}

async function getUserName(
  supabase: ReturnType<typeof createClient>,
  userId: string,
): Promise<string> {
  const { data } = await supabase
    .from('users')
    .select('name')
    .eq('id', userId)
    .single();
  return (data?.name as string | null) ?? 'Someone';
}

async function getItemName(
  supabase: ReturnType<typeof createClient>,
  itemId: string,
): Promise<string> {
  const { data } = await supabase
    .from('items')
    .select('name')
    .eq('id', itemId)
    .single();
  return (data?.name as string | null) ?? 'an item';
}

// ── Message builder ───────────────────────────────────────────────────────────

async function buildMessages(
  supabase: ReturnType<typeof createClient>,
  payload: WebhookPayload,
): Promise<ExpoPushMessage[]> {
  const { type, table, record, old_record } = payload;

  // ── borrow_requests ────────────────────────────────────────────────────────
  if (table === 'borrow_requests') {
    const ownerId = record.owner_id as string;
    const requesterId = record.requester_id as string;
    const itemId = record.item_id as string;
    const status = record.status as string;
    const oldStatus = old_record?.status as string | undefined;

    if (type === 'INSERT' && status === 'pending') {
      // New request → notify owner
      const token = await getPushToken(supabase, ownerId);
      if (!token) return [];
      const [requesterName, itemName] = await Promise.all([
        getUserName(supabase, requesterId),
        getItemName(supabase, itemId),
      ]);
      return [{
        to: token,
        title: 'New Borrow Request',
        body: `${requesterName} wants to borrow "${itemName}"`,
        data: { type: 'borrow_request_new', itemId },
        sound: 'default',
      }];
    }

    if (type === 'UPDATE' && oldStatus !== status) {
      if (status === 'approved') {
        // Request approved → notify requester
        const token = await getPushToken(supabase, requesterId);
        if (!token) return [];
        const [ownerName, itemName] = await Promise.all([
          getUserName(supabase, ownerId),
          getItemName(supabase, itemId),
        ]);
        return [{
          to: token,
          title: 'Request Approved 🎉',
          body: `${ownerName} approved your request for "${itemName}"`,
          data: { type: 'borrow_request_approved', itemId },
          sound: 'default',
        }];
      }

      if (status === 'denied') {
        // Request denied → notify requester
        const token = await getPushToken(supabase, requesterId);
        if (!token) return [];
        const [ownerName, itemName] = await Promise.all([
          getUserName(supabase, ownerId),
          getItemName(supabase, itemId),
        ]);
        return [{
          to: token,
          title: 'Request Declined',
          body: `${ownerName} declined your request for "${itemName}"`,
          data: { type: 'borrow_request_denied' },
          sound: 'default',
        }];
      }

      if (status === 'cancelled' && oldStatus === 'pending') {
        // Requester cancelled a pending request → notify owner
        const token = await getPushToken(supabase, ownerId);
        if (!token) return [];
        const [requesterName, itemName] = await Promise.all([
          getUserName(supabase, requesterId),
          getItemName(supabase, itemId),
        ]);
        return [{
          to: token,
          title: 'Request Cancelled',
          body: `${requesterName} cancelled their request for "${itemName}"`,
          data: { type: 'borrow_request_cancelled' },
          sound: 'default',
        }];
      }
    }

    return [];
  }

  // ── friend_connections ─────────────────────────────────────────────────────
  if (table === 'friend_connections') {
    const userId = record.user_id as string;
    const friendUserId = record.friend_user_id as string;
    const status = record.status as string;
    const oldStatus = old_record?.status as string | undefined;

    if (type === 'INSERT' && status === 'pending') {
      // Friend request sent → notify recipient
      const token = await getPushToken(supabase, friendUserId);
      if (!token) return [];
      const senderName = await getUserName(supabase, userId);
      return [{
        to: token,
        title: 'Friend Request',
        body: `${senderName} wants to be friends`,
        data: { type: 'friend_request_new' },
        sound: 'default',
      }];
    }

    if (type === 'UPDATE' && oldStatus !== status && status === 'active') {
      // Friend request accepted → notify the original sender
      const token = await getPushToken(supabase, userId);
      if (!token) return [];
      const friendName = await getUserName(supabase, friendUserId);
      return [{
        to: token,
        title: 'Friend Request Accepted 🎉',
        body: `${friendName} accepted your friend request`,
        data: { type: 'friend_request_accepted' },
        sound: 'default',
      }];
    }

    return [];
  }

  // ── content_reports (migration 055) → the moderators ──────────────────────
  // MODERATOR_USER_IDS: comma-separated Lenderoo user ids (function secret),
  // so reports can be acted on within 24 hours (App Store guideline 1.2).
  if (table === 'content_reports') {
    if (type !== 'INSERT') return [];
    const moderatorIds = (Deno.env.get('MODERATOR_USER_IDS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (moderatorIds.length === 0) return [];
    const { data } = await supabase.rpc('push_tokens_for', { p_users: moderatorIds });
    const tokens = [...new Set(((data ?? []) as { token: string }[]).map((r) => r.token).filter(Boolean))];
    if (tokens.length === 0) return [];
    const reasons: Record<string, string> = {
      photo: 'Inappropriate photo',
      text: 'Offensive name or text',
      harassment: 'Harassment or bullying',
      spam: 'Spam or scam',
      other: 'Something else',
    };
    const what = record.item_name
      ? `"${record.item_name}" (${record.reported_user_name ?? 'unknown owner'})`
      : (record.reported_user_name as string | null) ?? 'a person';
    return [{
      to: tokens,
      title: '🚩 New report',
      body: `${reasons[record.reason as string] ?? 'Report'}: ${what}. Review in Supabase → content_reports.`,
      data: { type: 'content_report', reportId: record.id },
      sound: 'default',
    }];
  }

  // ── items (availability, pending handoff) ────────────────────────────────
  if (table === 'items') {
    const itemId = record.id as string;
    const wasUnavailable = old_record?.is_unavailable === true;
    const isNowAvailable = record.is_unavailable === false;

    // Pending handoff just assigned to someone — they need to confirm
    // pickup (new borrower) or confirm return (owner reclaiming the item).
    const newRecipientId = record.pending_recipient_id as string | null;
    const oldRecipientId = old_record?.pending_recipient_id as string | null | undefined;
    if (type === 'UPDATE' && newRecipientId && newRecipientId !== oldRecipientId) {
      const token = await getPushToken(supabase, newRecipientId);
      if (token) {
        const ownerId = record.user_id as string;
        const isReturn = newRecipientId === ownerId;
        const itemName = await getItemName(supabase, itemId);
        return [{
          to: token,
          title: isReturn ? 'Confirm Return' : 'Confirm Pickup',
          body: `"${itemName}" is waiting for you to confirm`,
          data: { type: isReturn ? 'confirm_return' : 'confirm_pickup', itemId },
          sound: 'default',
        }];
      }
    }

    // Claim back — the owner closed the loan themselves (Force Return /
    // "Claim back") rather than confirming a return the borrower started.
    // A normal confirmed return has the owner as the old pending recipient,
    // so that case is excluded and the borrower isn't double-notified.
    const oldBorrowerId = old_record?.borrowed_by as string | null | undefined;
    const ownerId = record.user_id as string;
    const messages: ExpoPushMessage[] = [];
    // Who already got an item_available push for this change (not told twice by #13).
    const told = new Set<string>();

    if (
      type === 'UPDATE' &&
      oldBorrowerId &&
      record.borrowed_by == null &&
      oldRecipientId !== ownerId
    ) {
      const token = await getPushToken(supabase, oldBorrowerId);
      if (token) {
        const [itemName, ownerName] = await Promise.all([
          getItemName(supabase, itemId),
          getUserName(supabase, ownerId),
        ]);
        messages.push({
          to: token,
          title: 'Item returned',
          body: `${ownerName} marked "${itemName}" as returned.`,
          data: { type: 'item_claimed_back', itemId },
          sound: 'default',
        });
      }
    }

    if (type === 'UPDATE' && wasUnavailable && isNowAvailable) {
      // Owner flipped the item back to available → notify everyone waiting
      const { data: subs } = await supabase
        .from('item_availability_subscriptions')
        .select('user_id')
        .eq('item_id', itemId)
        .is('notified_at', null);

      if (subs && subs.length > 0) {
        const itemName = await getItemName(supabase, itemId);
        for (const sub of subs) {
          told.add(sub.user_id as string);
          const token = await getPushToken(supabase, sub.user_id as string);
          if (token) {
            messages.push({
              to: token,
              title: 'Now Available',
              body: `"${itemName}" is available to borrow again`,
              data: { type: 'item_available', itemId },
              sound: 'default',
            });
          }
        }

        // Clear all waiting subscriptions regardless of whether a push token
        // was on file, so the same subscriber isn't notified again next time.
        await supabase
          .from('item_availability_subscriptions')
          .update({ notified_at: new Date().toISOString() })
          .eq('item_id', itemId)
          .is('notified_at', null);
      }
    }

    // Saved items (#13, migration 052): the item is free to borrow again — back with the owner
    // (a return or claim-back, not a hand-on to the next borrower) or switched from unavailable
    // to available while not lent out. Everyone who saved it, can still see it and hasn't turned
    // the alert off is told; never the owner or whoever just had it.
    const backOnShelf =
      type === 'UPDATE' &&
      record.borrowed_by == null &&
      record.is_unavailable !== true &&
      (oldBorrowerId != null || wasUnavailable);
    if (backOnShelf) {
      const { data: watchers } = await supabase.rpc('saved_item_watchers', {
        p_item: itemId,
        p_exclude: oldBorrowerId ?? null,
      });
      const ids = ((watchers ?? []) as unknown[])
        .map((w) => (typeof w === 'string' ? w : (w as { saved_item_watchers: string }).saved_item_watchers))
        .filter((id) => id && !told.has(id));
      if (ids.length > 0) {
        const [itemName, ownerName] = await Promise.all([
          getItemName(supabase, itemId),
          getUserName(supabase, ownerId),
        ]);
        for (const id of ids) {
          const token = await getPushToken(supabase, id);
          if (token) {
            messages.push({
              to: token,
              title: 'Saved item is free',
              body: `${ownerName}'s "${itemName}" is free to borrow again.`,
              data: { type: 'saved_item_available', itemId },
              sound: 'default',
            });
          }
        }
      }
    }

    return messages;
  }

  return [];
}
