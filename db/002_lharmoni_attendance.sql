CREATE TABLE IF NOT EXISTS lharmoni_attendance_exports (
  id text PRIMARY KEY,
  filename text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  summary jsonb NOT NULL CHECK (jsonb_typeof(summary) = 'object'),
  source_rows jsonb NOT NULL CHECK (jsonb_typeof(source_rows) = 'array')
);
CREATE INDEX IF NOT EXISTS lharmoni_attendance_latest ON lharmoni_attendance_exports(imported_at DESC, id DESC);
