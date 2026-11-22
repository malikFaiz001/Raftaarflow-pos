-- deploy/postgres_bootstrap.sql
-- Raftaar Flow POS - PostgreSQL Database & Role Initialization Bootstrap (B3)
-- Execute as 'postgres' superuser:
--   psql -U postgres -v admin_password="'$ADMIN_PW'" -v app_password="'$APP_PW'" -f deploy/postgres_bootstrap.sql

\set ON_ERROR_STOP on

\echo '========================================================'
\echo ' Raftaar Flow POS - PostgreSQL Server Bootstrap'
\echo '========================================================'

-- 1. Create Migration / Schema Owner Role (lumapos_admin)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lumapos_admin') THEN
        CREATE ROLE lumapos_admin WITH LOGIN PASSWORD 'CHANGE_ME_ADMIN_PASSWORD';
        RAISE NOTICE 'Created role lumapos_admin';
    ELSE
        RAISE NOTICE 'Role lumapos_admin already exists';
    END IF;
END $$;

-- 2. Create Application Runtime Role (lumapos_app)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lumapos_app') THEN
        CREATE ROLE lumapos_app WITH LOGIN PASSWORD 'CHANGE_ME_APP_PASSWORD';
        RAISE NOTICE 'Created role lumapos_app';
    ELSE
        RAISE NOTICE 'Role lumapos_app already exists';
    END IF;
END $$;

-- 3. Create Production Database Owned by Schema Owner
SELECT 'CREATE DATABASE lumapos OWNER lumapos_admin'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'lumapos')\gexec

-- 4. Restrict Default Connection & Schema Privileges
REVOKE CONNECT ON DATABASE lumapos FROM PUBLIC;
GRANT CONNECT ON DATABASE lumapos TO lumapos_admin;
GRANT CONNECT ON DATABASE lumapos TO lumapos_app;

-- 5. Connect to lumapos Database to Configure Schema Security
\c lumapos

-- Revoke default PUBLIC schema creation rights (PostgreSQL 15+ hardening)
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- Grant Schema Ownership and Usage
GRANT ALL ON SCHEMA public TO lumapos_admin;
GRANT USAGE ON SCHEMA public TO lumapos_app;

-- Ensure lumapos_admin owns public schema
ALTER SCHEMA public OWNER TO lumapos_admin;

\echo '========================================================'
\echo ' PostgreSQL Bootstrap Completed Successfully!'
\echo ' lumapos_admin: Schema owner (used strictly for Alembic)'
\echo ' lumapos_app:   Runtime role  (least-privilege app role)'
\echo '========================================================'
