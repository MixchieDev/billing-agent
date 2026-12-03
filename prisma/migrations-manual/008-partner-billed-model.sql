-- billing-agent · migration 008 — "Bill to partner" billing model
-- ADDITIVE ONLY: one new value on an existing enum. No table or data changes.
-- Safe to re-run: IF NOT EXISTS.
-- Run over the DIRECT connection (port 5432). DDL fails on the 6543 pooler.
-- Run BEFORE deploying the code — the Partners page offers the new value.

-- Deliberately NOT inside a transaction: Postgres will not let a value added
-- by ALTER TYPE be used in the same transaction that adds it.
ALTER TYPE "BillingModel" ADD VALUE IF NOT EXISTS 'PARTNER_BILLED';

-- Nothing else. Switching a partner (e.g. Sterling Bank of Asia) to the new
-- model is done afterwards from the Partners page, deliberately, by an admin.
