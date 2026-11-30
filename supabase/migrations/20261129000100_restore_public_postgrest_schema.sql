-- Supabase PostgREST was configured with the sentinel schema
-- `pg_pgrst_no_exposed_schemas`, so every Data API query failed. Expose only
-- `public`; all application tables still have RLS enabled and no client policies.
alter role authenticator set pgrst.db_schemas = 'public';
notify pgrst, 'reload config';
