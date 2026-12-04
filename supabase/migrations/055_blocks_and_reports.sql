-- Blocking people and reporting content (App Store guideline 1.2: apps with
-- content from other people need a way to report it and to block abusive
-- users, and reports must be acted on within 24 hours).
--
-- Blocking (user_blocks):
--   * block_user() ends the friendship (both rows, any status), cancels
--     pending borrow requests between the two, and takes the person out of
--     the blocker's friend groups. Loans already handed over are left alone
--     so the item can still be returned.
--   * Either side of a block can't find the other (search, friend code,
--     contact matching) or send them a friend request. A request across a
--     block is dropped silently, so the blocked person can't tell.
--   * Only the blocker can see the block. Unblocking doesn't restore the
--     friendship.
--
-- Reports (content_reports): written by the reporter, read only by the
-- reporter (own rows) and the service role. Each new report sends a push to
-- the moderators (push-notifications function, MODERATOR_USER_IDS secret).

-- ============================================================================
-- user_blocks
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS user_blocks_blocked ON public.user_blocks (blocked_id);

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_blocks FROM anon;

-- Writes go through block_user() / unblock_user(); the blocker may read
-- their own list. The blocked person never sees the row.
DROP POLICY IF EXISTS "Blockers can view their blocks" ON public.user_blocks;
CREATE POLICY "Blockers can view their blocks"
  ON public.user_blocks
  FOR SELECT
  TO authenticated
  USING (blocker_id = auth.uid());

-- True if either person has blocked the other.
CREATE OR REPLACE FUNCTION public.is_blocked_between(p_a UUID, p_b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_blocks
    WHERE (blocker_id = p_a AND blocked_id = p_b)
       OR (blocker_id = p_b AND blocked_id = p_a)
  );
$$;

REVOKE ALL ON FUNCTION public.is_blocked_between(UUID, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.block_user(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_user_id IS NULL OR p_user_id = me THEN
    RAISE EXCEPTION 'You can''t block yourself';
  END IF;

  INSERT INTO public.user_blocks (blocker_id, blocked_id)
  VALUES (me, p_user_id)
  ON CONFLICT DO NOTHING;

  -- Friendship and friend requests, both directions.
  DELETE FROM public.friend_connections
  WHERE (user_id = me AND friend_user_id = p_user_id)
     OR (user_id = p_user_id AND friend_user_id = me);

  -- Borrow requests that haven't been approved yet, both directions.
  UPDATE public.borrow_requests
  SET status = 'cancelled', updated_at = now()
  WHERE status = 'pending'
    AND ((requester_id = me AND owner_id = p_user_id)
      OR (requester_id = p_user_id AND owner_id = me));

  -- Out of each other's friend groups.
  DELETE FROM public.friend_group_members m
  USING public.friend_groups g
  WHERE m.group_id = g.id
    AND ((g.owner_id = me AND m.friend_id = p_user_id)
      OR (g.owner_id = p_user_id AND m.friend_id = me));
END;
$$;

CREATE OR REPLACE FUNCTION public.unblock_user(p_user_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.user_blocks
  WHERE blocker_id = auth.uid() AND blocked_id = p_user_id;
$$;

-- The people I've blocked, for Settings → Blocked people.
CREATE OR REPLACE FUNCTION public.get_blocked_users()
RETURNS TABLE (id UUID, name TEXT, avatar_url TEXT, blocked_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.name, u.avatar_url, b.created_at
  FROM public.user_blocks b
  JOIN public.users u ON u.id = b.blocked_id
  WHERE b.blocker_id = auth.uid()
  ORDER BY b.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.block_user(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unblock_user(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_blocked_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_user(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unblock_user(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_blocked_users() TO authenticated;

-- ============================================================================
-- No friend connections across a block
-- ============================================================================

-- Returning NULL drops the row without an error, so a blocked person's
-- request looks sent to them but never arrives (and sends no push).
CREATE OR REPLACE FUNCTION public.drop_blocked_friend_connection()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_blocked_between(NEW.user_id, NEW.friend_user_id) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS friend_connections_drop_blocked ON public.friend_connections;
CREATE TRIGGER friend_connections_drop_blocked
  BEFORE INSERT ON public.friend_connections
  FOR EACH ROW EXECUTE FUNCTION public.drop_blocked_friend_connection();

-- ============================================================================
-- Finding people: never across a block (replaces the 049 versions)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.search_users(p_query TEXT)
RETURNS TABLE (id UUID, name TEXT, avatar_url TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH q AS (
    SELECT
      trim(coalesce(p_query, '')) AS raw,
      -- escape LIKE wildcards so "%" or "_" in the query match literally
      replace(replace(replace(trim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_') AS pattern
  )
  SELECT u.id, u.name, u.avatar_url
  FROM public.users u, q
  WHERE auth.uid() IS NOT NULL
    AND length(q.raw) >= 2
    AND u.id <> auth.uid()
    AND u.deleted_at IS NULL
    AND NOT public.is_blocked_between(auth.uid(), u.id)
    AND (
      u.name ILIKE '%' || q.pattern || '%'
      OR lower(u.email) = lower(q.raw)
    )
  ORDER BY u.name
  LIMIT 20;
$$;

CREATE OR REPLACE FUNCTION public.find_user_by_friend_code(p_code TEXT)
RETURNS TABLE (id UUID, name TEXT, avatar_url TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.name, u.avatar_url
  FROM public.users u
  WHERE auth.uid() IS NOT NULL
    AND u.deleted_at IS NULL
    AND u.friend_code = upper(trim(coalesce(p_code, '')))
    AND NOT public.is_blocked_between(auth.uid(), u.id)
  LIMIT 1;
$$;

-- ============================================================================
-- content_reports
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID DEFAULT auth.uid() REFERENCES public.users(id) ON DELETE SET NULL,
  reported_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  -- Set when the report is about an item (its name, description or photos).
  item_id UUID REFERENCES public.items(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('photo', 'text', 'harassment', 'spam', 'other')),
  details TEXT CHECK (details IS NULL OR length(details) <= 1000),
  -- What the reporter saw, kept in case the content is changed or deleted.
  item_name TEXT,
  reported_user_name TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  moderator_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  CHECK (reported_user_id IS NOT NULL OR item_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS content_reports_open ON public.content_reports (created_at DESC) WHERE status = 'open';

ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.content_reports FROM anon;

DROP POLICY IF EXISTS "Users can report content" ON public.content_reports;
CREATE POLICY "Users can report content"
  ON public.content_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND status = 'open'
    AND moderator_notes IS NULL
    AND resolved_at IS NULL
  );

DROP POLICY IF EXISTS "Users can view their own reports" ON public.content_reports;
CREATE POLICY "Users can view their own reports"
  ON public.content_reports
  FOR SELECT
  TO authenticated
  USING (reporter_id = auth.uid());

-- Fill in the names server-side so the snapshot can't be forged, and the
-- item's owner when only the item was given.
CREATE OR REPLACE FUNCTION public.fill_content_report()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.item_id IS NOT NULL THEN
    SELECT i.name, coalesce(NEW.reported_user_id, i.user_id)
    INTO NEW.item_name, NEW.reported_user_id
    FROM public.items i WHERE i.id = NEW.item_id;
  END IF;
  IF NEW.reported_user_id IS NOT NULL THEN
    SELECT u.name INTO NEW.reported_user_name
    FROM public.users u WHERE u.id = NEW.reported_user_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS content_reports_fill ON public.content_reports;
CREATE TRIGGER content_reports_fill
  BEFORE INSERT ON public.content_reports
  FOR EACH ROW EXECUTE FUNCTION public.fill_content_report();

-- Push the moderators (push-notifications function, migration 028's webhook).
DROP TRIGGER IF EXISTS content_reports_notify_push ON public.content_reports;
CREATE TRIGGER content_reports_notify_push
  AFTER INSERT ON public.content_reports
  FOR EACH ROW EXECUTE FUNCTION public.notify_push_webhook();
