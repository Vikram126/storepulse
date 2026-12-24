-- Up Migration

-- Permissions are granted to this role. The app's own login is added to it by
-- db/grant-app.mjs, so no workspace-specific ID is needed here.
CREATE ROLE portal_app NOLOGIN;
GRANT USAGE ON SCHEMA portal TO portal_app;

CREATE TABLE portal.users (
  id    text PRIMARY KEY, -- Databricks user ID. It never changes, unlike an email.
  email text NOT NULL UNIQUE CHECK (email = lower(email))
);

-- A person can have more than one role.
CREATE TABLE portal.user_roles (
  user_id text NOT NULL REFERENCES portal.users,
  role    text NOT NULL CHECK (role IN ('requester', 'data_owner', 'admin')),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE portal.datasets (
  id             text PRIMARY KEY,
  full_name      text NOT NULL UNIQUE, -- Unity Catalog name: catalog.schema.table
  description    text NOT NULL,
  classification text NOT NULL CHECK (classification IN ('Internal', 'Restricted')),
  owner_id       text NOT NULL REFERENCES portal.users
);

CREATE TABLE portal.agents (
  id          text PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  description text NOT NULL
);

-- An agent works only for people who can read every one of its datasets.
CREATE TABLE portal.agent_datasets (
  agent_id   text NOT NULL REFERENCES portal.agents,
  dataset_id text NOT NULL REFERENCES portal.datasets,
  PRIMARY KEY (agent_id, dataset_id)
);

CREATE TABLE portal.requests (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requester_id text NOT NULL REFERENCES portal.users,
  dataset_id   text NOT NULL REFERENCES portal.datasets,
  reason       text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  created_at   timestamptz NOT NULL DEFAULT now(),

  -- What the data owner decided.
  decision     text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'approved', 'rejected')),
  decided_by   text REFERENCES portal.users,
  decided_at   timestamptz,

  -- What the portal last did in Unity Catalog. This is only the portal's own record:
  -- to show whether someone has access, ask Unity Catalog.
  -- A failed grant is 'failed'. A failed revoke stays 'granted', because access remains.
  access_state      text NOT NULL DEFAULT 'not_started'
                    CHECK (access_state IN ('not_started', 'granted', 'failed', 'revoked')),
  access_error_code text, -- A short code, never a raw error message.

  CONSTRAINT decision_has_a_decider CHECK (
    (decision = 'pending') = (decided_by IS NULL) AND (decision = 'pending') = (decided_at IS NULL)
  ),
  CONSTRAINT no_self_decision CHECK (decided_by <> requester_id),
  CONSTRAINT access_needs_approval CHECK (decision = 'approved' OR access_state = 'not_started'),
  CONSTRAINT error_matches_state CHECK (
    CASE access_state
      WHEN 'failed' THEN access_error_code IS NOT NULL
      WHEN 'granted' THEN true
      ELSE access_error_code IS NULL
    END
  )
);

-- One open request per person and dataset. A request is open while it is pending, or
-- approved and not yet revoked. After a rejection or a revoke, the person can ask again.
CREATE UNIQUE INDEX one_open_request ON portal.requests (requester_id, dataset_id)
  WHERE decision = 'pending' OR (decision = 'approved' AND access_state <> 'revoked');

CREATE INDEX requests_by_dataset ON portal.requests (dataset_id, id);

-- Kept in the same database as requests, so a change and its audit row can be saved
-- in one transaction: either both are saved or neither is.
CREATE TABLE portal.audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  -- Not a foreign key, so an attempt by someone the portal doesn't know can be recorded.
  actor_id    text NOT NULL,
  actor_email text NOT NULL,
  action      text NOT NULL CHECK (action IN ('request', 'approve', 'reject', 'grant', 'revoke')),
  result      text NOT NULL CHECK (result IN ('success', 'failed')),
  request_id  bigint REFERENCES portal.requests,
  dataset_id  text REFERENCES portal.datasets,
  details     text
);

-- The app can read everything, but in part 1 it changes nothing.
GRANT SELECT ON portal.users, portal.user_roles, portal.datasets, portal.agents,
  portal.agent_datasets, portal.requests, portal.audit_log TO portal_app;

-- The app can add audit rows but not edit or delete them, or choose their ID or time.
GRANT INSERT (actor_id, actor_email, action, result, request_id, dataset_id, details)
  ON portal.audit_log TO portal_app;
