-- Up Migration

ALTER TABLE portal.requests
  -- Set while a grant or revoke is running, so that only one can run at a time.
  -- It ends by itself, so a request is not stuck if the app stops halfway.
  ADD COLUMN lock_id      uuid,
  ADD COLUMN locked_until timestamptz,
  -- When the portal last recorded the result of a grant or revoke.
  ADD COLUMN access_changed_at timestamptz,
  ADD CONSTRAINT lock_has_an_end CHECK ((lock_id IS NULL) = (locked_until IS NULL)),
  ADD CONSTRAINT lock_needs_approval CHECK (decision = 'approved' OR lock_id IS NULL);

-- A retry and a revoke are recorded when they start, as well as when they end.
ALTER TABLE portal.audit_log
  DROP CONSTRAINT audit_log_result_check,
  ADD CONSTRAINT audit_log_result_check CHECK (result IN ('started', 'success', 'failed'));

-- The app can add a request, but not choose its ID, time or decision.
GRANT INSERT (requester_id, dataset_id, reason) ON portal.requests TO portal_app;

-- It can record a decision and its result, but not change who asked, for what, or why.
-- It cannot delete requests, or change people, roles, datasets or agents.
GRANT UPDATE (decision, decided_by, decided_at, access_state, access_error_code, access_changed_at,
  lock_id, locked_until) ON portal.requests TO portal_app;
