# Collections upgrade — production migration runbook

The collections stack cannot be merged before this runs: the code selects columns
that production does not have yet, so every collections endpoint (and the invoice
pages that now read `balanceDue`) would 500.

**The whole migration is additive.** No `DROP`, no column type changes, no data
rewritten. Existing rows gain new columns with defaults.

---

## Before you start

- [ ] **Take a backup.** Supabase → Database → Backups. Note the restore point.
- [ ] Have the **direct connection string** ready — port **5432**, not the 6543
      pooler. DDL fails on the pooler, and `prisma migrate diff` hangs on it.
      Supabase → Project Settings → Database → Connection string → **Direct**.
- [ ] Nobody is mid-invoice-run. Quietest slot is right after the 8 AM Manila cron.

Everything below assumes:

```bash
export DIRECT_URL="postgresql://...:5432/postgres"   # NOT 6543
```

---

## Step 1 — schema

`001-collections-upgrade.sql` adds 2 enum values, 4 enum types, 12 columns and
3 indexes (collections plus contract renewals). It is idempotent: re-running it changes nothing, and it has been
executed against staging to prove both.

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/001-collections-upgrade.sql
```

No psql? Paste the file into the Supabase SQL editor instead — that connects
directly and is not affected by the pooler.

## Step 2 — the four new tables

The SQL above deliberately does not hand-write `CREATE TABLE`; Prisma generates
those correctly including foreign keys.

```bash
DATABASE_URL="$DIRECT_URL" npx prisma db push
```

Expect it to report creating `CollectionRun`, `InvoicePayment`, `PdcCheck` and
`PromiseToPay`, and **no other changes**. If it proposes dropping or altering
anything, stop and re-check — that is not expected.

## Step 3 — backfill

New columns land empty. `balanceDue` in particular is read by the invoice list,
so this is not optional.

```bash
DATABASE_URL="$DIRECT_URL" npx tsx prisma/backfill-collections.ts
```

Sets `amountPaidTotal` / `balanceDue` on every invoice, and
`wht2307Status = PENDING` for paid invoices that had withholding. Idempotent.

## Step 4 — verify before deploying any code

```bash
npx tsx prisma/migrations-manual/check-migration.ts
```

Wants to print `READY — schema is fully migrated`, `balanceDue` set on every
invoice, and the sweep's `autoSendLevels`. Do not merge until it does.

## Step 5 — merge and deploy

Only now. The branch is `feat/collections-pr9-wht2307` (19 commits, main already
merged in).

## Step 6 — renewals

The nightly job also raises renewal reminders, 45 days ahead by default
(`renewals.leadDays` in Settings). It only ever creates in-app notifications —
it never emails a client.

Right after deploying, open **Renewals** and look at the "No renewal date"
count. Every active contract without an end date can never trigger a reminder,
and today that is **all 203 of them** — the field has never been captured. The
feature is only as good as that backfill, so setting those dates is the real
launch task.

## Step 7 — confirm the collections sweep is still dormant

The nightly sweep is wired into the existing daily cron, so deploying arms the
schedule. It ships **dormant** — `collections.autoSendLevels` defaults to `[]`
and the in-sweep fallback is `[]` too, so a missing settings row means silence,
not "chase everything".

After the first nightly run, check `CollectionRun`:

```sql
SELECT "runDate", "invoicesScanned", "followUpsSent", suppressed
FROM "CollectionRun" ORDER BY "runDate" DESC LIMIT 3;
```

Expect `followUpsSent = 0` and `suppressed` describing what it *would* have
sent. That report is what Mich reviews before any level is armed in Settings.

**If `followUpsSent` is not 0, something armed it — set
`collections.autoSendLevels` to `[]` in Settings immediately.**

---

## Rollback

Code: revert the deploy. The added columns are harmless to the old code — it
never selects them — so **the schema does not need to be rolled back**, and
leaving it in place means no data loss from the backfill.

If the schema must go, restore the backup from step 0. Dropping the columns by
hand would discard any payments recorded through the new path.

---

## Known state at time of writing (2026-09-08)

Preflight against production says NOT READY, as expected — none of the 12
columns, 4 tables or 4 enum types exist yet, and neither
`InvoiceStatus.PARTIALLY_PAID` nor `NotificationType.CONTRACT_RENEWAL` is
present. That is exactly what this runbook adds.

203 of 203 active contracts have no `contractEndDate`. Nothing breaks — they
simply show under "No renewal date" until someone fills them in.


---

# Migration 002 — renewal outcome tracking

Adds the `RenewalOutcome` enum and the `ContractRenewal` table, which records
what happened at the end of each contract term — renewed, not renewing, or
lapsed — with the old and new dates, the fee before and after, who decided and
when. History rather than a status field, so last cycle's outcome survives the
next one and a renewal rate is computable.

Additive only. Run **after** 001, over the direct 5432 connection:

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/002-renewal-tracking.sql
DATABASE_URL="$DIRECT_URL" npx prisma db push
```

`db push` should report creating **only** `ContractRenewal`. Then confirm:

```bash
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

The enum SQL was executed against staging, where it already exists, to prove it
is valid and re-runnable (1/1 statements, no change).

Marking a contract "not renewing" deliberately does **not** stop its billing —
the term stands and invoices keep generating until someone changes the contract
status. Ending billing stays a separate, deliberate act.


---

# Migration 003 — per-client follow-up control

Adds `Contract.followUpEnabled` (default true). New invoices inherit it at
creation, so a client set to manual follow-up stops entering the nightly ladder
from their next invoice onward.

Additive only, one column. Run over the direct 5432 connection:

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/003-contract-followup-flag.sql
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

No `prisma db push` needed — there are no new tables.

Validated by executing against staging, where the column already exists: 1/1
statements, no change.

## Turning the existing book off

The column defaults to **true**, so migrating changes nothing on its own. Two
separate things have to be switched off to stop automated chasing today:

1. `Contract.followUpEnabled = false` — stops FUTURE invoices for that client
   entering the ladder.
2. `Invoice.followUpEnabled = false` on the invoices already raised — the
   ladder reads the flag on the invoice, not the contract, so existing invoices
   keep being chased until this is set.

Doing only the first is the easy mistake: the client looks switched off in the
contracts list while their existing overdue invoices are still being emailed.

---

# Migration 004 — "received in" bank on payments

Adds `InvoicePayment.receivedInBank` and `receivedInAccountNo`. Record Payment
now asks which of the entity's bank accounts (the list on its invoices) the
money went into. Required for bank transfers and cheques, optional for cash,
not asked for HitPay. Feeds the cash management app's actual collections per
bank account.

Additive only, two nullable columns. **Run before deploying the code** — the new
code reads these columns, so deploying first breaks Record Payment:

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/004-payment-received-in.sql
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

No `prisma db push` needed — there are no new tables.

---

# Migration 005 — daily Worklist

Adds the `WorklistStatus` enum and two tables, `WorklistItem` and
`WorklistNote`, for the Worklist page under Getting paid. No existing table
changes. The file is idempotent and has been run twice against staging, after
which `prisma migrate diff` from staging to `schema.prisma` was empty.

**Run before deploying the code.** The Worklist page and its API read these
tables, so deploying first makes that one page fail; nothing else is affected.

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/005-worklist.sql
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

No psql? Paste the file into the Supabase SQL editor. No `prisma db push`
needed: the SQL creates the tables itself.

Rollback, if ever needed (drops worklist data only):

```sql
DROP TABLE IF EXISTS "WorklistNote"; DROP TABLE IF EXISTS "WorklistItem"; DROP TYPE IF EXISTS "WorklistStatus";
```

---

# Migration 006 — per-partner follow-up switch

Adds `Partner.followUpEnabled` (boolean, default `true`). A partner switched off
means contracts created under it start with automated follow-up off, and its
consolidated bills are never chased by the ladder — how RCBC works. Existing
partners and contracts are untouched by the migration itself.

**Run before deploying the code.** The Partners page and its API read the
column; deploying first makes that page fail.

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/006-partner-followup-flag.sql
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

No psql? Paste the file into the Supabase SQL editor. No `prisma db push`
needed — the SQL adds the column itself.

Rollback:

```sql
ALTER TABLE "Partner" DROP COLUMN IF EXISTS "followUpEnabled";
```


---

# Migration 007 — Get started (onboarding gate)

Adds `User.onboardingWalkthroughAt` and `User.onboardingCompletedAt`. A user
with no completion date is sent to `/get-started` instead of the dashboard
until they finish the course (admins are never gated). The migration backfills
both dates for every existing user, so nobody who already uses the system is
sent to the course; only users created afterwards are.

**Run before deploying the code.** The dashboard layout reads the column on
every page load; deploying first breaks every dashboard page.

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/007-user-onboarding.sql
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

No psql? Paste the file into the Supabase SQL editor. No `prisma db push`
needed.

Rollback:

```sql
ALTER TABLE "User" DROP COLUMN IF EXISTS "onboardingWalkthroughAt";
ALTER TABLE "User" DROP COLUMN IF EXISTS "onboardingCompletedAt";
```

---

# Migration 008 — "Bill to partner" billing model

Adds the value `PARTNER_BILLED` to the `BillingModel` enum. A partner on this
model is addressed exactly like Globe: the invoice's Bill To, Attention,
address and recipients come from the partner record and the client appears on
the line item only. It exists so a partner such as Sterling Bank of Asia can be
billed under its own name without being labelled "Globe Innove".

No table or data changes. Nothing moves to the new model by itself — an admin
switches the partner on the Partners page afterwards.

**Run before deploying the code.** The Partners page offers the new value, and
Prisma rejects a value the database does not know.

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/008-partner-billed-model.sql
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

No psql? Paste the file into the Supabase SQL editor. No `prisma db push`
needed.

Afterwards, on the Partners page: open **Sterling Bank of Asia (SBA)**, set
*Billing Model* to **Bill to partner**, check *Invoice To*, *Attention*, the
address (currently blank) and the recipient list, and save. Invoices generated
from then on carry the bank's name; invoices already issued are unchanged.

Rollback: Postgres cannot drop an enum value. Set any partner using it back to
`DIRECT` and leave the value in place; it is harmless unused.

---

# Migration 009 — two RCBC rosters (Payroll Service / Payroll Subscription)

RCBC now has two rosters that are uploaded separately and invoiced separately
every month, both billed headcount × rate. Adds the enum `RcbcBillingType`,
the column `RcbcEndClient.billingType` (default `PAYROLL_SERVICE` — **wrong, see
migration 010**: the existing roster is Payroll Subscription), the column
`Invoice.rcbcBillingType` (left NULL on invoices already issued), and widens
the roster's unique key from (name, month) to (name, month, billingType) so a
client may sit on both rosters in the same month.

No data changes. Existing rows, invoices and the monthly routine are unaffected;
the Payroll Service roster is exactly what the page showed before.

**Run before deploying the code.** The RCBC page filters on the new column.

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/009-rcbc-billing-types.sql
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

The check now also confirms the old index `RcbcEndClient_name_month_key` is
gone and the new three-column one is present. If it reports the old index
still present, the two rosters would collide on insert — re-run the file.

No psql? Paste the file into the Supabase SQL editor. No `prisma db push`
needed.

Afterwards, on RCBC Management: the roster switch at the top of the page picks
Payroll Service or Payroll Subscription. Import the subscription file with the
switch on Payroll Subscription; Generate Invoice runs once per roster per month.

Rollback (loses nothing that existed before 009):

```sql
DROP INDEX IF EXISTS "RcbcEndClient_name_month_billingType_key";
DELETE FROM "RcbcEndClient" WHERE "billingType" = 'PAYROLL_SUBSCRIPTION';
ALTER TABLE "RcbcEndClient" DROP COLUMN IF EXISTS "billingType";
ALTER TABLE "Invoice" DROP COLUMN IF EXISTS "rcbcBillingType";
CREATE UNIQUE INDEX IF NOT EXISTS "RcbcEndClient_name_month_key" ON "RcbcEndClient" ("name", "month");
DROP TYPE IF EXISTS "RcbcBillingType";
```

---

# Migration 010 — the original RCBC roster is Payroll SUBSCRIPTION

Migration 009 labelled every pre-existing roster row and every earlier RCBC
invoice as `PAYROLL_SERVICE`. That name was wrong: the roster the team had been
uploading all along is **Payroll Subscription**, and **Payroll Service** is the
new, empty one. This migration moves the labels (roster rows, the ten untyped
invoices, and the column default) and changes nothing else. It is reversible
by swapping the two values back.

Verified before writing: no Payroll Subscription rows existed yet, so the
update cannot collide on the roster's unique key.

**Run before merging the matching code** (the code's "missing type" default and
the untyped-invoice rule both move to Payroll Subscription). Either order is
safe — nothing errors — but until both are done the page opens on an empty
roster and the data sits under the other tab.

```bash
psql "$DIRECT_URL" -f prisma/migrations-manual/010-rcbc-original-roster-is-subscription.sql
DATABASE_URL="$DIRECT_URL" npx tsx prisma/migrations-manual/check-migration.ts
```

Expected: `UPDATE 1592` (or however many roster rows exist), `UPDATE 10`,
`ALTER TABLE`, then READY with `rcbc rosters: PAYROLL_SUBSCRIPTION=1592`.
