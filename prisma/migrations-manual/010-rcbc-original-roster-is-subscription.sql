-- billing-agent · migration 010 — the roster that always existed is Payroll SUBSCRIPTION
-- Migration 009 labelled every pre-existing RCBC roster row and invoice as
-- PAYROLL_SERVICE. That was the wrong name: the roster the team has been
-- uploading all along is the Payroll Subscription one, and Payroll Service is
-- the new, empty roster. This moves the labels; nothing else changes.
-- DATA CHANGE, deliberate and reversible (swap the two values back).
-- Safe to re-run: every statement is a no-op the second time.
-- Run over the DIRECT connection (port 5432).

BEGIN;

-- Every row that 009 defaulted to PAYROLL_SERVICE was really Payroll Subscription.
-- (Checked before writing: no Payroll Subscription rows existed yet, so this
-- cannot collide on the (name, month, billingType) key.)
UPDATE "RcbcEndClient"
   SET "billingType" = 'PAYROLL_SUBSCRIPTION'
 WHERE "billingType" = 'PAYROLL_SERVICE';

-- The consolidated invoices issued before the split were all from that roster.
UPDATE "Invoice"
   SET "rcbcBillingType" = 'PAYROLL_SUBSCRIPTION'
 WHERE "billingModel" = 'RCBC_CONSOLIDATED'
   AND "rcbcBillingType" IS NULL;

-- A row written without a roster (there should be none) lands on the original one.
ALTER TABLE "RcbcEndClient"
  ALTER COLUMN "billingType" SET DEFAULT 'PAYROLL_SUBSCRIPTION';

COMMIT;
