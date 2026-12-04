/**
 * LOCAL TEST DATA ONLY. Fills both RCBC rosters for one month with invented
 * end-clients so the roster switch, uploads and the two invoices can be tried
 * against a throwaway database. Refuses to run against anything but localhost.
 *
 *   DATABASE_URL=postgresql://localhost:5432/billing_agent_test npx tsx scripts/seed-rcbc-rosters-local.ts
 */
import { PrismaClient } from '../src/generated/prisma';

const url = process.env.DATABASE_URL || '';
if (!/localhost|127\.0\.0\.1/.test(url)) {
  console.error('Refusing: DATABASE_URL is not a localhost database.');
  process.exit(1);
}
const prisma = new PrismaClient();

// Stored the way the app stores it: UTC midnight on the 1st (`new Date('2026-11-01')`).
const MONTH = new Date('2026-11-01'); // November 2026
// Subscription is the original (big) roster; Service is the new one.
const subscription = [
  ['Hopewell Sales Corp (test)', 68],
  ['Blue Harbor Logistics (test)', 120],
  ['Northfield Dental (test)', 14],
  ['Cebu Grain Traders (test)', 42],
] as const;
const service = [
  ['Hopewell Sales Corp (test)', 68], // same client on both rosters, on purpose
  ['Maple Street Bakery (test)', 9],
  ['Pioneer Tech Services (test)', 33],
] as const;

(async () => {
  for (const [name, employeeCount] of service) {
    await prisma.rcbcEndClient.upsert({
      where: { name_month_billingType: { name, month: MONTH, billingType: 'PAYROLL_SERVICE' } },
      update: { employeeCount },
      create: { name, employeeCount, ratePerEmployee: 75, month: MONTH, billingType: 'PAYROLL_SERVICE' },
    });
  }
  for (const [name, employeeCount] of subscription) {
    await prisma.rcbcEndClient.upsert({
      where: { name_month_billingType: { name, month: MONTH, billingType: 'PAYROLL_SUBSCRIPTION' } },
      update: { employeeCount },
      create: { name, employeeCount, ratePerEmployee: 75, month: MONTH, billingType: 'PAYROLL_SUBSCRIPTION' },
    });
  }
  const counts = await prisma.rcbcEndClient.groupBy({ by: ['billingType'], _count: true });
  console.log(counts.map(c => `${c.billingType}=${c._count}`).join(', '));
  await prisma.$disconnect();
})();
