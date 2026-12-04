/**
 * Reporting and blocking (migration 055). Pure: no React Native or Supabase.
 * The database enforces the rules; this holds the wording and validation the
 * screens share.
 */

export type ReportReason = 'photo' | 'text' | 'harassment' | 'spam' | 'other';

/** Same keys as content_reports.reason's CHECK constraint. */
export const REPORT_REASONS: { key: ReportReason; label: string }[] = [
  { key: 'photo', label: 'Inappropriate photo' },
  { key: 'text', label: 'Offensive name or text' },
  { key: 'harassment', label: 'Harassment or bullying' },
  { key: 'spam', label: 'Spam or scam' },
  { key: 'other', label: 'Something else' },
];

export const MAX_REPORT_DETAILS = 1000;

export type ReportTarget =
  | { kind: 'person'; userId: string; name: string }
  | { kind: 'item'; itemId: string; itemName: string; ownerId: string; ownerName: string };

/** What the report screen says it's about. */
export function reportTitle(target: ReportTarget): string {
  return target.kind === 'item' ? `Report "${target.itemName}"` : `Report ${target.name}`;
}

/** The person behind the reported content (who can be blocked afterwards). */
export function reportedPerson(target: ReportTarget): { id: string; name: string } {
  return target.kind === 'item'
    ? { id: target.ownerId, name: target.ownerName }
    : { id: target.userId, name: target.name };
}

/**
 * Why a report can't be sent yet, or null when it can. "Something else"
 * needs a few words, since there's nothing else to go on.
 */
export function reportError(reason: ReportReason | null, details: string): string | null {
  if (!reason) return 'Choose a reason.';
  const text = details.trim();
  if (text.length > MAX_REPORT_DETAILS) return `Keep it under ${MAX_REPORT_DETAILS} characters.`;
  if (reason === 'other' && text.length === 0) return 'Tell us what\'s wrong.';
  return null;
}

/** The row to insert (names and the item's owner are filled in by the database). */
export function reportRow(target: ReportTarget, reason: ReportReason, details: string) {
  const text = details.trim();
  return {
    reason,
    details: text.length > 0 ? text : null,
    ...(target.kind === 'item'
      ? { item_id: target.itemId, reported_user_id: target.ownerId }
      : { reported_user_id: target.userId }),
  };
}

/** Confirmation text for blocking someone. */
export function blockConfirmMessage(name: string, hasOpenLoans: boolean): string {
  const base =
    `${name} won't be able to find you, see your things or send you requests, and you'll ` +
    `stop being friends. They won't be told.`;
  return hasOpenLoans
    ? `${base} Things already lent between you stay listed until they're returned.`
    : base;
}
