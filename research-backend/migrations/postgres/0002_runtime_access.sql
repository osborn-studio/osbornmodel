BEGIN;

DO $access$
DECLARE
  table_name text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'osbornmodel_runtime') THEN
    GRANT USAGE ON SCHEMA research TO osbornmodel_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA research TO osbornmodel_runtime;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA research TO osbornmodel_runtime;
    ALTER DEFAULT PRIVILEGES IN SCHEMA research
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO osbornmodel_runtime;
    ALTER DEFAULT PRIVILEGES IN SCHEMA research
      GRANT USAGE, SELECT ON SEQUENCES TO osbornmodel_runtime;

    FOREACH table_name IN ARRAY ARRAY[
      'jobs', 'sections', 'reports', 'fresh_data_runs', 'corpus_docs', 'job_queue'
    ] LOOP
      EXECUTE format('DROP POLICY IF EXISTS osbornmodel_runtime_full_access ON research.%I', table_name);
      EXECUTE format(
        'CREATE POLICY osbornmodel_runtime_full_access ON research.%I FOR ALL TO osbornmodel_runtime USING (true) WITH CHECK (true)',
        table_name
      );
    END LOOP;
  END IF;
END
$access$;

COMMIT;
