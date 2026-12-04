import { PrismaClient } from '@/generated/prisma';
const need = {
  invoiceCols: ['createdById','reviewFlag','amountPaidTotal','balanceDue','wht2307Status',
    'wht2307ReceivedAt','followUpPausedUntil','suspensionNoticeAt','suspendedAt',
    'wht2307RequestCount','wht2307RequestedAt','rcbcBillingType'],
  rcbcCols: ['billingType'],
  // Unique indexes that replaced an earlier one — the old name must be GONE
  // and the new one present, or the two rosters collide on insert.
  indexes: [['RcbcEndClient','RcbcEndClient_name_month_billingType_key']],
  goneIndexes: [['RcbcEndClient','RcbcEndClient_name_month_key']],
  contractCols: ['renewalNoticeAt','followUpEnabled'],
  partnerCols: ['followUpEnabled'],
  userCols: ['onboardingWalkthroughAt','onboardingCompletedAt'],
  paymentCols: ['receivedInBank','receivedInAccountNo'],
  tables: ['CollectionRun','InvoicePayment','PdcCheck','PromiseToPay','ContractRenewal',
    'WorklistItem','WorklistNote'],
  enums: ['PdcStatus','PtpStatus','ReviewFlag','Wht2307Status','RenewalOutcome','WorklistStatus',
    'RcbcBillingType'],
  // Values added to EXISTING enums — easy to miss, since the type is present
  // either way. Checked as [type, value].
  enumValues: [['InvoiceStatus','PARTIALLY_PAID'], ['NotificationType','CONTRACT_RENEWAL'],
    ['BillingModel','PARTNER_BILLED']],
};
(async () => {
  const p = new PrismaClient();
  const q = (s: string) => p.$queryRawUnsafe<any[]>(s);
  const cols = (await q(`SELECT column_name c FROM information_schema.columns WHERE table_name='Invoice'`)).map(r=>r.c);
  const ccols = (await q(`SELECT column_name c FROM information_schema.columns WHERE table_name='Contract'`)).map(r=>r.c);
  const pcols = (await q(`SELECT column_name c FROM information_schema.columns WHERE table_name='InvoicePayment'`)).map(r=>r.c);
  const parcols = (await q(`SELECT column_name c FROM information_schema.columns WHERE table_name='Partner'`)).map(r=>r.c);
  const ucols = (await q(`SELECT column_name c FROM information_schema.columns WHERE table_name='User'`)).map(r=>r.c);
  const rcols = (await q(`SELECT column_name c FROM information_schema.columns WHERE table_name='RcbcEndClient'`)).map(r=>r.c);
  const idx = (await q(`SELECT tablename||'.'||indexname i FROM pg_indexes WHERE schemaname='public'`)).map(r=>r.i);
  const tabs = (await q(`SELECT table_name t FROM information_schema.tables WHERE table_schema='public'`)).map(r=>r.t);
  const enums = (await q(`SELECT typname e FROM pg_type WHERE typtype='e'`)).map(r=>r.e);
  const values = (await q(`SELECT t.typname||'.'||e.enumlabel v FROM pg_enum e
    JOIN pg_type t ON t.oid=e.enumtypid`)).map(r=>r.v);
  const miss = {
    columns: need.invoiceCols.filter(c => !cols.includes(c)),
    contractColumns: need.contractCols.filter(c => !ccols.includes(c)),
    paymentColumns: need.paymentCols.filter(c => !pcols.includes(c)),
    partnerColumns: need.partnerCols.filter(c => !parcols.includes(c)),
    userColumns: need.userCols.filter(c => !ucols.includes(c)),
    rcbcColumns: need.rcbcCols.filter(c => !rcols.includes(c)),
    indexes: need.indexes.filter(([t, i]) => !idx.includes(`${t}.${i}`)),
    staleIndexes: need.goneIndexes.filter(([t, i]) => idx.includes(`${t}.${i}`)),
    tables: need.tables.filter(t => !tabs.includes(t)),
    enums: need.enums.filter(e => !enums.includes(e)),
    enumValues: need.enumValues.filter(([t, v]) => !values.includes(`${t}.${v}`)),
  };
  const ready = Object.values(miss).every(a => a.length === 0);
  console.log(ready ? 'READY — schema is fully migrated' : 'NOT READY');
  if (!ready) {
    if (miss.columns.length)         console.log('  missing Invoice columns :', miss.columns.join(', '));
    if (miss.contractColumns.length) console.log('  missing Contract columns:', miss.contractColumns.join(', '));
    if (miss.paymentColumns.length)  console.log('  missing Payment columns :', miss.paymentColumns.join(', '));
    if (miss.partnerColumns.length)  console.log('  missing Partner columns :', miss.partnerColumns.join(', '));
    if (miss.userColumns.length)     console.log('  missing User columns    :', miss.userColumns.join(', '));
    if (miss.rcbcColumns.length)     console.log('  missing RcbcEndClient columns:', miss.rcbcColumns.join(', '));
    if (miss.indexes.length)         console.log('  missing indexes         :', miss.indexes.map(([t,i])=>`${t}.${i}`).join(', '));
    if (miss.staleIndexes.length)    console.log('  old indexes still present:', miss.staleIndexes.map(([t,i])=>`${t}.${i}`).join(', '), ' <- drop them; the rosters collide otherwise');
    if (miss.tables.length)          console.log('  missing tables          :', miss.tables.join(', '));
    if (miss.enums.length)           console.log('  missing enum types      :', miss.enums.join(', '));
    if (miss.enumValues.length)      console.log('  missing enum values     :', miss.enumValues.map(([t,v])=>`${t}.${v}`).join(', '));
  } else {
    const b = await q(`SELECT count(*)::int n, count("balanceDue")::int filled FROM "Invoice"`);
    console.log(`  backfill: ${b[0].filled}/${b[0].n} invoices have balanceDue set` +
      (b[0].filled < b[0].n ? '  <- run the backfill' : '  <- done'));
    const s = await q(`SELECT value FROM "Settings" WHERE key='collections.autoSendLevels'`);
    console.log(`  sweep: autoSendLevels = ${s.length ? JSON.stringify(s[0].value) : 'no row (defaults to dormant)'}`);
    const o = await q(`SELECT count(*)::int n, count("onboardingCompletedAt")::int done FROM "User"`);
    console.log(`  onboarding: ${o[0].done}/${o[0].n} users marked complete` +
      (o[0].done < o[0].n ? '  <- the rest will land on Get started at next sign-in' : ''));
    const rc = await q(`SELECT "billingType" t, count(*)::int n FROM "RcbcEndClient" GROUP BY 1 ORDER BY 1`);
    console.log(`  rcbc rosters: ${rc.map((x: { t: string; n: number }) => `${x.t}=${x.n}`).join(', ') || 'empty'}`);
    const r = await q(`SELECT count(*)::int n, count("contractEndDate")::int dated
      FROM "Contract" WHERE status='ACTIVE'`);
    console.log(`  renewals: ${r[0].dated}/${r[0].n} active contracts have a renewal date` +
      (r[0].dated < r[0].n ? '  <- the rest can never be reminded' : ''));
  }
  await p.$disconnect();
})();
