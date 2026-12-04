/**
 * Blocking people and reporting content (migration 055).
 */
import { supabase } from "../supabase";
import { reportRow, type ReportReason, type ReportTarget } from "../safety";

export interface BlockedUser {
  id: string;
  name: string;
  avatarUrl?: string;
  blockedAt: Date;
}

/** Ends the friendship and any requests; they can't find or add you again. */
export async function blockUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('block_user', { p_user_id: userId });
  if (error) throw error;
}

/** Lets them find you again. Doesn't bring the friendship back. */
export async function unblockUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('unblock_user', { p_user_id: userId });
  if (error) throw error;
}

export async function getBlockedUsers(): Promise<BlockedUser[]> {
  const { data, error } = await supabase.rpc('get_blocked_users');
  if (error) throw error;
  return ((data ?? []) as { id: string; name: string | null; avatar_url: string | null; blocked_at: string }[]).map(
    (r) => ({
      id: r.id,
      name: r.name ?? 'Someone',
      avatarUrl: r.avatar_url ?? undefined,
      blockedAt: new Date(r.blocked_at),
    }),
  );
}

export async function reportContent(target: ReportTarget, reason: ReportReason, details: string): Promise<void> {
  const { error } = await supabase.from('content_reports').insert(reportRow(target, reason, details));
  if (error) throw error;
}
