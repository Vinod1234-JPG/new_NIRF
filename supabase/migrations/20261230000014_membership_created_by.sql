-- Record who created each account (owner decision 2026-12-30), so the HOD can see which
-- Coordinator created which Faculty member.
--
-- Additive only: one nullable column, filled for existing accounts from the audit log.
-- Nothing is deleted or overwritten.

ALTER TABLE public.nirf_memberships
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Backfill from the audit log: the account-creation entry records the creator (actor_id)
-- and the new account's email. Only rows that are still empty are filled.
UPDATE public.nirf_memberships m
SET created_by = src.actor_id
FROM (
  SELECT DISTINCT ON (u.id) u.id AS user_id, a.actor_id
  FROM public.nirf_audit a
  JOIN auth.users u
    ON lower(u.email) = lower(a.after_values ->> 'email')
  WHERE a.action IN ('member.provisioned', 'member.invited')
    AND a.actor_id IS NOT NULL
  ORDER BY u.id, a.created_at ASC
) src
WHERE m.user_id = src.user_id
  AND m.created_by IS NULL
  AND src.actor_id <> m.user_id;

CREATE INDEX IF NOT EXISTS idx_nirf_memberships_created_by
  ON public.nirf_memberships (created_by);
