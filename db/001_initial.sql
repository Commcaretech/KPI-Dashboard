CREATE TABLE IF NOT EXISTS projects (
  id text PRIMARY KEY CHECK (id IN ('april', 'lharmoni')),
  name text NOT NULL, start_date date, end_date date, status text
);
INSERT INTO projects (id, name) VALUES ('april', 'Project APRIL'), ('lharmoni', 'Project L''Harmoni') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS accounts (
  username text PRIMARY KEY, password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','staff','viewer')),
  projects text[] NOT NULL CHECK (projects <@ ARRAY['april','lharmoni'] AND cardinality(projects) > 0)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, username text NOT NULL REFERENCES accounts ON DELETE CASCADE, expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS login_attempts (
  subject text PRIMARY KEY, attempts integer NOT NULL, expires timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS seniors (
  project text REFERENCES projects, member_id text NOT NULL, centre text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY (project, member_id)
);
CREATE INDEX IF NOT EXISTS seniors_centre ON seniors(project, centre);
CREATE TABLE IF NOT EXISTS project_records (
  project text NOT NULL, kind text NOT NULL CHECK (kind IN ('onboarding','prediction','validation','usage','participation','assessment','study')),
  id text NOT NULL, member_id text NOT NULL, record_date date NOT NULL, data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  revision integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(),
  prediction_id text GENERATED ALWAYS AS (CASE WHEN kind = 'validation' THEN data->>'predictionId' END) STORED,
  prediction_kind text GENERATED ALWAYS AS (CASE WHEN kind = 'validation' THEN 'prediction' END) STORED,
  PRIMARY KEY (project, kind, id),
  UNIQUE (project, kind, id, member_id),
  FOREIGN KEY (project, member_id) REFERENCES seniors(project, member_id),
  FOREIGN KEY (project, prediction_kind, prediction_id, member_id) REFERENCES project_records(project, kind, id, member_id),
  CHECK (NOT (project = 'april' AND kind = 'participation') AND NOT (project = 'lharmoni' AND kind IN ('onboarding','prediction','validation','usage'))),
  CHECK (kind <> 'validation' OR prediction_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS records_member ON project_records(project, member_id, kind, record_date DESC);
CREATE INDEX IF NOT EXISTS records_date ON project_records(project, kind, record_date DESC, id DESC);
CREATE TABLE IF NOT EXISTS kpi_settings (
  project text REFERENCES projects, version integer NOT NULL, settings jsonb NOT NULL, effective_date date NOT NULL,
  actor text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(project, version)
);
CREATE TABLE IF NOT EXISTS import_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project text NOT NULL REFERENCES projects, dataset text NOT NULL,
  filename text NOT NULL, actor text NOT NULL, imported_at timestamptz NOT NULL DEFAULT now(), saved int NOT NULL,
  failed int NOT NULL, duplicates int NOT NULL, missing_ids int NOT NULL, invalid_scores int NOT NULL
);
CREATE INDEX IF NOT EXISTS imports_latest ON import_history(project, imported_at DESC);
CREATE TABLE IF NOT EXISTS audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project text NOT NULL REFERENCES projects, actor text NOT NULL,
  action text NOT NULL, kind text NOT NULL, record_id text NOT NULL, previous jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
