-- The stack's database roles (0013 item 5), run by the db-roles service as the Postgres superuser
-- at every start. Idempotent. Passwords are set by the service from deploy/.env, not here.
--
-- lanstage_migrator runs every module's migrations and owns the tables. CREATEROLE lets migrations
-- create each module's NOLOGIN app role (lanstage_<module>_app); since Postgres 16 it manages only
-- the roles it created or was given ADMIN OPTION on, and it can never create a superuser.
-- lanstage_app is the login role every module serves as: no superuser, no BYPASSRLS, owns nothing,
-- reaching tables only through the app roles the modules' migrations grant it. It is shared, so it
-- holds every module's app role: RLS keeps tenants apart, but nothing in the database keeps one
-- module out of another's tables until each module has a login role of its own.

-- The roles of a cluster from before 0036 carry the working name: rename each to its lanstage_
-- name, first, so the block below finds them instead of making empty ones. A rename keeps the
-- role's OID, so its grants, memberships, owned tables and RLS policies, and so the data, follow
-- it. A name already taken is left alone, never merged. The old name stays here, a listed
-- exception of scripts/check-naming; deploy/test-roles.sh, which is not, splits it so the check
-- does not see it.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT rolname, 'lanstage_' || substr(rolname, 8) AS want FROM pg_roles
    WHERE rolname LIKE 'canccu\_%' AND NOT rolsuper
  LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = r.want) THEN
      RAISE NOTICE 'role % kept: % exists already', r.rolname, r.want;
    ELSE
      EXECUTE format('ALTER ROLE %I RENAME TO %I', r.rolname, r.want);
    END IF;
  END LOOP;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lanstage_migrator') THEN
    CREATE ROLE lanstage_migrator LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS NOCREATEDB;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lanstage_app') THEN
    CREATE ROLE lanstage_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
  END IF;
END
$$;
-- Re-asserted every start, so a role changed by hand is put back.
ALTER ROLE lanstage_migrator NOSUPERUSER NOBYPASSRLS NOCREATEDB;
ALTER ROLE lanstage_app NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;

GRANT USAGE, CREATE ON SCHEMA public TO lanstage_migrator;
GRANT USAGE ON SCHEMA public TO lanstage_app;
REVOKE CREATE ON SCHEMA public FROM lanstage_app;

-- A stack that ran before the split made its tables and app roles as the superuser: hand them to
-- the migrator, so later migrations (a drop included) may change them and it may grant the roles.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.relname FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles o ON o.oid = c.relowner
    WHERE n.nspname = 'public' AND o.rolsuper AND c.relkind IN ('r', 'p', 'v', 'm')
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO lanstage_migrator', r.relname);
  END LOOP;
  FOR r IN
    SELECT rolname FROM pg_roles
    WHERE rolname LIKE 'lanstage\_%\_app' AND NOT rolcanlogin AND NOT rolsuper
  LOOP
    EXECUTE format('GRANT %I TO lanstage_migrator WITH ADMIN OPTION', r.rolname);
  END LOOP;
END
$$;
