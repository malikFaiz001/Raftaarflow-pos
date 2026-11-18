-- =============================================================================
-- LumaPOS — PostgreSQL 18 Database Role & Privilege Bootstrap Script
-- =============================================================================
-- Authority: Canonical Requirements Specification v2.2.3 §8.2 & SC-18
-- Execution: Must be executed by a PostgreSQL Superuser (e.g. postgres)
-- Prerequisite: The target database 'lumapos' must already be provisioned:
--               psql -h 127.0.0.1 -p 5433 -U postgres -c "CREATE DATABASE lumapos;"
-- Connection: Connect directly to 'lumapos':
--             psql -h 127.0.0.1 -p 5433 -U postgres -d lumapos -f bootstrap_roles.sql
-- Purpose: Establishes strict separation of duties between schema owner
--          (lumapos_admin) and runtime application pool (lumapos_app).
-- =============================================================================

-- 0. Prerequisite Verification Guard
-- Halts execution if the operator accidentally runs this against a maintenance DB
DO $$
BEGIN
    IF current_database() != 'lumapos' THEN
        RAISE EXCEPTION 'Target database mismatch: currently connected to "%". This bootstrap script must be executed connected to database "lumapos". Provision database "lumapos" first (CREATE DATABASE lumapos;), then connect to "lumapos" to execute this script.', current_database();
    END IF;
END $$;

-- 1. Create Migration / Administration Role (Schema & Object Owner)
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lumapos_admin') THEN
        CREATE ROLE lumapos_admin WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION_ADMIN_SECRET';
        RAISE NOTICE 'Role lumapos_admin created successfully';
    ELSE
        RAISE NOTICE 'Role lumapos_admin already exists';
    END IF;
END $$;

-- 2. Create Runtime Application Role (Least-Privilege Connection Pool)
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lumapos_app') THEN
        CREATE ROLE lumapos_app WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION_APP_SECRET';
        RAISE NOTICE 'Role lumapos_app created successfully';
    ELSE
        RAISE NOTICE 'Role lumapos_app already exists';
    END IF;
END $$;

-- 3. Database Ownership & Schema Privileges
-- Sets ownership of lumapos database to lumapos_admin
ALTER DATABASE lumapos OWNER TO lumapos_admin;

-- Revoke default public creation permissions to prevent unauthorized objects
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO lumapos_admin;
GRANT USAGE ON SCHEMA public TO lumapos_app;
GRANT CONNECT ON DATABASE lumapos TO lumapos_app;

-- 4. Default Privileges for Objects Created by lumapos_admin in Schema public
-- Ensures tables and sequences created by Alembic migrations automatically receive least-privilege grants
ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public 
    GRANT SELECT, INSERT ON TABLES TO lumapos_app;

ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public 
    GRANT USAGE, SELECT ON SEQUENCES TO lumapos_app;

-- 5. Explicit Table-Level Privilege Boundaries (Post-Migration Enforcement)
-- Note: When tables are created by migrations, the following permissions apply:
--
-- Mutable Catalog & Operational Tables:
-- GRANT SELECT, INSERT, UPDATE ON TABLE products TO lumapos_app;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE categories TO lumapos_app;
-- GRANT SELECT, INSERT, UPDATE ON TABLE shop_settings TO lumapos_app;
--
-- Immutable Audit & Ledger Tables (Strictly Append-Only: NO UPDATE, NO DELETE, NO TRUNCATE):
-- GRANT SELECT, INSERT ON TABLE sales TO lumapos_app;
-- GRANT SELECT, INSERT ON TABLE sale_items TO lumapos_app;
-- GRANT SELECT, INSERT ON TABLE stock_movements TO lumapos_app;
--
-- REVOKE UPDATE, DELETE, TRUNCATE ON TABLE sales FROM lumapos_app;
-- REVOKE UPDATE, DELETE, TRUNCATE ON TABLE sale_items FROM lumapos_app;
-- REVOKE UPDATE, DELETE, TRUNCATE ON TABLE stock_movements FROM lumapos_app;
--
-- Sequence Access:
-- GRANT USAGE, SELECT ON SEQUENCE sale_number_seq TO lumapos_app;

-- 6. ADR-0004 Decision Dependency Guard
-- -----------------------------------------------------------------------------
-- WARNING: Direct UPDATE on products.stock depends on the Product Owner's
-- decision on ADR-0004 (Stock Mutation Enforcement):
--
--   - Under Option A (Database-Enforced Trigger):
--     lumapos_app retains UPDATE on products (enforced at commit by deferred trigger).
--
--   - Under Option B (SECURITY DEFINER Function):
--     Direct UPDATE on products.stock will be REVOKED from lumapos_app, and
--     stock adjustments will be channeled strictly through fn_mutate_product_stock()
--     owned by lumapos_admin with restricted search_path.
--
-- This script does NOT select between Option A and Option B prematurely.
-- =============================================================================
