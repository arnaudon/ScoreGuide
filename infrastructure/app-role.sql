-- The role the app itself connects with: it reads and writes rows, and nothing
-- else. The superuser is kept for migrations, backups and pgadmin.
--
-- Requires the `app_password` psql variable. Idempotent: the deploy runs it
-- before starting the containers, which also applies a changed password.

SELECT 'CREATE ROLE scoreguide_app LOGIN'
WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'scoreguide_app')
\gexec

ALTER ROLE scoreguide_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';

GRANT USAGE ON SCHEMA public TO scoreguide_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO scoreguide_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO scoreguide_app;
-- Tables that later migrations create (they run as the superuser running this).
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO scoreguide_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO scoreguide_app;
