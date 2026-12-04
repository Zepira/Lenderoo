// Checks blocking and reporting (migration 055) against the LOCAL stack with
// the demo seed loaded:
//
//   npx supabase start --exclude edge-runtime,logflare,vector,studio
//   npx supabase db reset
//   node scripts/check-blocks-reports.mjs
//
// Sam (demo user) blocks Ahmed and reports one of Priya's items; everything is
// put back at the end. Never point this at the hosted project.

import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const API_URL = status.API_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(API_URL)) throw new Error(`Refusing to run against ${API_URL}`);
const PASSWORD = readFileSync(new URL('../supabase/seed.sql', import.meta.url), 'utf8').match(/crypt\('([^']+)'/)[1];

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const anon = createClient(API_URL, status.ANON_KEY, opts);
const admin = createClient(API_URL, status.SERVICE_ROLE_KEY, opts);

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
  if (!ok) failures++;
}
async function signIn(email) {
  const c = createClient(API_URL, status.ANON_KEY, opts);
  const { data, error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`sign in ${email}: ${error.message}`);
  return { c, id: data.user.id };
}

const sam = await signIn('demo@lenderoo.test');
const ahmed = await signIn('ahmed@lenderoo.test');
const priya = await signIn('priya@lenderoo.test');
const pair = `and(user_id.eq.${sam.id},friend_user_id.eq.${ahmed.id}),and(user_id.eq.${ahmed.id},friend_user_id.eq.${sam.id})`;

// Snapshot what blocking changes, to put it back afterwards.
const { data: friendRows } = await admin.from('friend_connections').select('*').or(pair);
const { data: pendingRequests } = await admin
  .from('borrow_requests')
  .select('id')
  .eq('status', 'pending')
  .or(`and(requester_id.eq.${sam.id},owner_id.eq.${ahmed.id}),and(requester_id.eq.${ahmed.id},owner_id.eq.${sam.id})`);
const { data: memberships } = await admin.from('friend_group_members').select('*').in('friend_id', [sam.id, ahmed.id]);
const { data: samUser } = await admin.from('users').select('friend_code').eq('id', sam.id).single();

try {
  // ── Before ────────────────────────────────────────────────────────────────
  check('Sam and Ahmed start as friends', (friendRows ?? []).length === 2);
  const before = await ahmed.c.from('items').select('id').eq('user_id', sam.id);
  check("Ahmed can see Sam's items before the block", (before.data ?? []).length > 0, before.error?.message);

  // ── Block ─────────────────────────────────────────────────────────────────
  const self = await sam.c.rpc('block_user', { p_user_id: sam.id });
  check("Sam can't block himself", Boolean(self.error));

  const block = await sam.c.rpc('block_user', { p_user_id: ahmed.id });
  check('Sam blocks Ahmed', !block.error, block.error?.message);

  const { data: afterRows } = await admin.from('friend_connections').select('id').or(pair);
  check('The friendship is gone (both rows)', (afterRows ?? []).length === 0);

  // Only what Ahmed is still borrowing stays visible, so it can be returned.
  const after = await ahmed.c.from('items').select('id, borrowed_by').eq('user_id', sam.id);
  check(
    "Ahmed only sees Sam's items he's still borrowing",
    (after.data ?? []).length < (before.data ?? []).length && (after.data ?? []).every((i) => i.borrowed_by === ahmed.id),
    JSON.stringify(after.data),
  );

  if ((pendingRequests ?? []).length > 0) {
    const { data } = await admin.from('borrow_requests').select('status').in('id', pendingRequests.map((r) => r.id));
    check('Pending borrow requests between them are cancelled', data.every((r) => r.status === 'cancelled'));
  } else {
    console.log('SKIP  no pending borrow requests between Sam and Ahmed in the seed');
  }

  const { data: groupsLeft } = await admin
    .from('friend_group_members')
    .select('group_id, friend_groups!inner(owner_id)')
    .eq('friend_id', ahmed.id)
    .eq('friend_groups.owner_id', sam.id);
  check("Ahmed is out of Sam's friend groups", (groupsLeft ?? []).length === 0);

  const s1 = await ahmed.c.rpc('search_users', { p_query: 'Sam' });
  check("Ahmed can't find Sam by name", !(s1.data ?? []).some((u) => u.id === sam.id), s1.error?.message);
  const s2 = await sam.c.rpc('search_users', { p_query: 'Ahmed' });
  check("Sam can't find Ahmed by name either", !(s2.data ?? []).some((u) => u.id === ahmed.id));
  const s3 = await ahmed.c.rpc('find_user_by_friend_code', { p_code: samUser.friend_code });
  check("Ahmed can't find Sam by friend code", (s3.data ?? []).length === 0);

  const req = await ahmed.c.from('friend_connections').insert({ user_id: ahmed.id, friend_user_id: sam.id, status: 'pending' });
  const { data: reqRows } = await admin.from('friend_connections').select('id').or(pair);
  check("Ahmed's friend request doesn't error (he can't tell)", !req.error, req.error?.message);
  check("…but it never arrives", (reqRows ?? []).length === 0);

  const seenByAhmed = await ahmed.c.from('user_blocks').select('*');
  check("Ahmed can't see that he's blocked", (seenByAhmed.data ?? []).length === 0);
  const seenBySam = await sam.c.rpc('get_blocked_users');
  check('Sam sees Ahmed in his blocked list', (seenBySam.data ?? []).some((u) => u.id === ahmed.id && u.name), seenBySam.error?.message);
  const forged = await ahmed.c.from('user_blocks').insert({ blocker_id: ahmed.id, blocked_id: priya.id });
  check("Blocks can't be written directly (only via block_user)", Boolean(forged.error));

  // ── Unblock ───────────────────────────────────────────────────────────────
  const unblock = await sam.c.rpc('unblock_user', { p_user_id: ahmed.id });
  check('Sam unblocks Ahmed', !unblock.error, unblock.error?.message);
  const list = await sam.c.rpc('get_blocked_users');
  check('His blocked list is empty again', (list.data ?? []).length === 0);
  const s4 = await ahmed.c.rpc('search_users', { p_query: 'Sam' });
  check('Ahmed can find Sam again', (s4.data ?? []).some((u) => u.id === sam.id));
  const { data: stillGone } = await admin.from('friend_connections').select('id').or(pair);
  check("Unblocking doesn't bring the friendship back", (stillGone ?? []).length === 0);

  // ── Reports ───────────────────────────────────────────────────────────────
  const { data: priyaItem } = await admin.from('items').select('id, name').eq('user_id', priya.id).limit(1).single();
  const rep = await sam.c
    .from('content_reports')
    .insert({ item_id: priyaItem.id, reason: 'photo', details: 'Not a photo of the item' })
    .select('id, reported_user_id, item_name, reported_user_name, status')
    .single();
  check('Sam reports one of Priya\'s items', !rep.error, rep.error?.message);
  check('The report fills in the owner and names', rep.data?.reported_user_id === priya.id && rep.data?.item_name === priyaItem.name && rep.data?.reported_user_name === 'Priya Nair', JSON.stringify(rep.data));
  const personRep = await sam.c.from('content_reports').insert({ reported_user_id: ahmed.id, reason: 'harassment' });
  check('Sam reports a person', !personRep.error, personRep.error?.message);

  const priyaSees = await priya.c.from('content_reports').select('id');
  check("Priya can't see reports about her", (priyaSees.data ?? []).length === 0);
  const samSees = await sam.c.from('content_reports').select('id');
  check('Sam sees his own reports', (samSees.data ?? []).length === 2);

  const asOther = await sam.c.from('content_reports').insert({ reporter_id: priya.id, reported_user_id: ahmed.id, reason: 'spam' });
  check("Sam can't file a report as Priya", Boolean(asOther.error));
  const preResolved = await sam.c.from('content_reports').insert({ reported_user_id: ahmed.id, reason: 'spam', status: 'actioned' });
  check("Sam can't file a report that's already resolved", Boolean(preResolved.error));
  const badReason = await sam.c.from('content_reports').insert({ reported_user_id: ahmed.id, reason: 'boring' });
  check('Unknown reasons are refused', Boolean(badReason.error));
  const empty = await sam.c.from('content_reports').insert({ reason: 'other' });
  check('A report must be about a person or an item', Boolean(empty.error));
  const edit = await sam.c.from('content_reports').update({ status: 'dismissed' }).eq('reporter_id', sam.id).select('id');
  check("Reporters can't change a report's status", Boolean(edit.error) || (edit.data ?? []).length === 0);
  const anonRep = await anon.from('content_reports').insert({ reported_user_id: ahmed.id, reason: 'spam' });
  check("Signed-out clients can't report", Boolean(anonRep.error));
} finally {
  // ── Put everything back ─────────────────────────────────────────────────
  await admin.from('user_blocks').delete().or(`blocker_id.eq.${sam.id},blocker_id.eq.${ahmed.id}`);
  await admin.from('content_reports').delete().eq('reporter_id', sam.id);
  await admin.from('friend_connections').delete().or(pair);
  if (friendRows?.length) await admin.from('friend_connections').insert(friendRows);
  if (pendingRequests?.length) await admin.from('borrow_requests').update({ status: 'pending' }).in('id', pendingRequests.map((r) => r.id));
  if (memberships?.length) await admin.from('friend_group_members').upsert(memberships);
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
