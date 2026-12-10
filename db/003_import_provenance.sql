ALTER TABLE import_history ADD COLUMN IF NOT EXISTS rollback_supported boolean NOT NULL DEFAULT false;
ALTER TABLE import_history ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE seniors ADD COLUMN IF NOT EXISTS import_id bigint REFERENCES import_history(id);
ALTER TABLE project_records ADD COLUMN IF NOT EXISTS import_id bigint REFERENCES import_history(id);
ALTER TABLE lharmoni_attendance_exports ADD COLUMN IF NOT EXISTS import_id bigint REFERENCES import_history(id);
CREATE INDEX IF NOT EXISTS seniors_import_id ON seniors(import_id) WHERE import_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS records_import_id ON project_records(import_id) WHERE import_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attendance_import_id ON lharmoni_attendance_exports(import_id) WHERE import_id IS NOT NULL;
