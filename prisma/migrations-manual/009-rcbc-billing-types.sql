-- billing-agent · migration 009 — two RCBC rosters (Payroll Service / Payroll Subscription)
-- ADDITIVE: one enum type, two columns with defaults, and the roster's unique
-- key widened from (name, month) to (name, month, billingType).
-- No data changes: every existing roster row becomes PAYROLL_SERVICE, which is
-- what it already was. Safe to re-run: IF NOT EXISTS / IF EXISTS throughout.
-- Run over the DIRECT connection (port 5432). DDL fails on the 6543 pooler.
-- Run BEFORE deploying the code — the RCBC page filters on the new column.

BEGIN;

DO $$ BEGIN
  CREATE TYPE "RcbcBillingType" AS ENUM ('PAYROLL_SERVICE', 'PAYROLL_SUBSCRIPTION');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "RcbcEndClient"
  ADD COLUMN IF NOT EXISTS "billingType" "RcbcBillingType" NOT NULL DEFAULT 'PAYROLL_SERVICE';

-- Which roster a consolidated invoice came from. Left NULL on the invoices
-- already issued; the code reads NULL as Payroll Service.
ALTER TABLE "Invoice"
  ADD COLUMN IF NOT EXISTS "rcbcBillingType" "RcbcBillingType";

-- The same client may now appear on both rosters in the same month.
DROP INDEX IF EXISTS "RcbcEndClient_name_month_key";
CREATE UNIQUE INDEX IF NOT EXISTS "RcbcEndClient_name_month_billingType_key"
  ON "RcbcEndClient" ("name", "month", "billingType");

COMMIT;
