import prisma from './prisma';
import { calculateBilling, generateBillingNo } from './utils';
import { BillingModel, InvoiceStatus, VatType, BillingFrequency } from '@/generated/prisma';
import {
  DEFAULT_RCBC_BILLING_TYPE,
  rcbcBillingTypeLabel,
  rcbcInvoiceTypeWhere,
  rcbcLineDescription,
  type RcbcBillingTypeCode,
} from './rcbc-billing-type';

export interface RcbcMonthSummary {
  month: Date;
  monthLabel: string;
  billingType: RcbcBillingTypeCode;
  billingTypeLabel: string;
  totalClients: number;
  totalEmployees: number;
  serviceFee: number;
  vatAmount: number;
  grossAmount: number;
  withholdingTax: number;
  netAmount: number;
  clients: {
    id: string;
    name: string;
    employeeCount: number;
    ratePerEmployee: number;
    amount: number;
  }[];
}

function monthRange(monthStr: string) {
  const [year, month] = monthStr.split('-').map(Number);
  return {
    startOfMonth: new Date(year, month - 1, 1),
    endOfMonth: new Date(year, month, 0, 23, 59, 59),
  };
}

// Get the RCBC billing summary for one roster in one month
export async function getRcbcMonthSummary(
  monthStr: string,
  billingType: RcbcBillingTypeCode = DEFAULT_RCBC_BILLING_TYPE,
): Promise<RcbcMonthSummary | null> {
  const { startOfMonth, endOfMonth } = monthRange(monthStr);

  const clients = await prisma.rcbcEndClient.findMany({
    where: {
      month: { gte: startOfMonth, lte: endOfMonth },
      billingType,
      isActive: true,
    },
    orderBy: { name: 'asc' },
  });

  if (clients.length === 0) {
    return null;
  }

  let totalEmployees = 0;
  let totalServiceFee = 0;

  const clientDetails = clients.map(client => {
    const rate = Number(client.ratePerEmployee);
    const amount = client.employeeCount * rate;
    totalEmployees += client.employeeCount;
    totalServiceFee += amount;

    return {
      id: client.id,
      name: client.name,
      employeeCount: client.employeeCount,
      ratePerEmployee: rate,
      amount,
    };
  });

  // VAT-exclusive, with withholding
  const calculation = calculateBilling(totalServiceFee, false, true, true);

  const monthLabel = startOfMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return {
    month: startOfMonth,
    monthLabel,
    billingType,
    billingTypeLabel: rcbcBillingTypeLabel(billingType),
    totalClients: clients.length,
    totalEmployees,
    serviceFee: calculation.serviceFee,
    vatAmount: calculation.vatAmount,
    grossAmount: calculation.grossAmount,
    withholdingTax: calculation.withholdingTax,
    netAmount: calculation.netAmount,
    clients: clientDetails,
  };
}

// Months that have rows on the given roster, newest first
export async function getRcbcAvailableMonths(
  billingType: RcbcBillingTypeCode = DEFAULT_RCBC_BILLING_TYPE,
): Promise<string[]> {
  const clients = await prisma.rcbcEndClient.findMany({
    where: { billingType },
    select: { month: true },
    distinct: ['month'],
    orderBy: { month: 'desc' },
  });

  return clients.map(c => {
    const date = new Date(c.month);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  });
}

// Generate the consolidated RCBC invoice for one roster in one month
export async function generateRcbcInvoice(
  monthStr: string,
  userId: string,
  billingType: RcbcBillingTypeCode = DEFAULT_RCBC_BILLING_TYPE,
): Promise<{
  success: boolean;
  invoiceId?: string;
  error?: string;
}> {
  const summary = await getRcbcMonthSummary(monthStr, billingType);
  const typeLabel = rcbcBillingTypeLabel(billingType);

  if (!summary || summary.clients.length === 0) {
    return {
      success: false,
      error: `No active RCBC ${typeLabel} clients found for ${monthStr}`,
    };
  }

  // One invoice per roster per month. The other roster's invoice for the same
  // month does not count — two RCBC invoices a month is the normal outcome.
  const existingInvoice = await prisma.invoice.findFirst({
    where: {
      billingModel: BillingModel.RCBC_CONSOLIDATED,
      isConsolidated: true,
      ...rcbcInvoiceTypeWhere(billingType),
      periodStart: { gte: summary.month },
      periodEnd: { lte: new Date(summary.month.getFullYear(), summary.month.getMonth() + 1, 0) },
      status: { notIn: [InvoiceStatus.CANCELLED, InvoiceStatus.REJECTED, InvoiceStatus.VOID] },
    },
  });

  if (existingInvoice) {
    return {
      success: false,
      error: `A ${typeLabel} invoice already exists for ${summary.monthLabel}. Invoice #${existingInvoice.billingNo}`,
    };
  }

  const rcbcPartner = await prisma.partner.findUnique({
    where: { code: 'RCBC' },
    include: { company: true },
  });

  if (!rcbcPartner) {
    return {
      success: false,
      error: 'RCBC partner not found. Please create it first.',
    };
  }

  const company = rcbcPartner.company;

  const billingNo = generateBillingNo(
    company.invoicePrefix || 'INV',
    company.nextInvoiceNo
  );

  const periodStart = summary.month;
  const periodEnd = new Date(summary.month.getFullYear(), summary.month.getMonth() + 1, 0);

  const invoice = await prisma.invoice.create({
    data: {
      billingNo,
      companyId: company.id,
      partnerId: rcbcPartner.id,
      customerName: rcbcPartner.invoiceTo || 'RIZAL COMMERCIAL BANKING CORPORATION',
      attention: rcbcPartner.attention,
      customerAddress: rcbcPartner.address,
      // Full recipient list (sending prefers customerEmails); legacy field
      // mirrors the first address.
      customerEmail: (rcbcPartner.emails || rcbcPartner.email)?.split(',')[0]?.trim() || null,
      customerEmails: rcbcPartner.emails || rcbcPartner.email,
      // Both rosters are payroll work; the YTO export reads this as the product.
      productType: 'PAYROLL',
      rcbcBillingType: billingType,
      statementDate: new Date(),
      dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      periodStart,
      periodEnd,
      periodDescription: `for the month of ${summary.monthLabel}`,
      serviceFee: summary.serviceFee,
      vatAmount: summary.vatAmount,
      grossAmount: summary.grossAmount,
      withholdingTax: summary.withholdingTax,
      netAmount: summary.netAmount,
      balanceDue: summary.netAmount,
      vatType: VatType.VAT,
      hasWithholding: true,
      withholdingCode: 'WC160',
      billingFrequency: BillingFrequency.MONTHLY,
      status: InvoiceStatus.PENDING,
      billingModel: BillingModel.RCBC_CONSOLIDATED,
      isConsolidated: true,
      // RCBC is chased through the bank's own process, not the reminder ladder:
      // a consolidated bill for dozens of end-clients must never trigger an
      // automatic "your account will be set to read-only" letter. The switch
      // lives on the partner; someone can still send a reminder by hand.
      followUpEnabled: rcbcPartner.followUpEnabled,
      remarks: `Consolidated ${typeLabel} billing for ${summary.totalClients} RCBC end-clients`,
      lineItems: {
        create: summary.clients.map((client, index) => ({
          description: rcbcLineDescription(billingType, client.name),
          quantity: client.employeeCount,
          unitPrice: client.ratePerEmployee,
          serviceFee: client.amount,
          vatAmount: client.amount * 0.12,
          withholdingTax: client.amount * 0.02,
          amount: client.amount * 1.12 - client.amount * 0.02,
          endClientName: client.name,
          employeeCount: client.employeeCount,
          sortOrder: index,
        })),
      },
    },
    include: {
      lineItems: true,
    },
  });

  await prisma.company.update({
    where: { id: company.id },
    data: { nextInvoiceNo: { increment: 1 } },
  });

  // Audit log - only if the user exists
  try {
    const userExists = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (userExists) {
      await prisma.auditLog.create({
        data: {
          userId,
          action: 'RCBC_INVOICE_GENERATED',
          entityType: 'Invoice',
          entityId: invoice.id,
          details: {
            month: monthStr,
            billingType,
            totalClients: summary.totalClients,
            netAmount: summary.netAmount,
          },
        },
      });
    }
  } catch (auditError) {
    console.warn('Failed to create audit log:', auditError);
  }

  await prisma.notification.create({
    data: {
      type: 'INVOICE_PENDING',
      title: `RCBC ${typeLabel} Invoice Created`,
      message: `Invoice ${billingNo} (${typeLabel}) for ${summary.monthLabel} is pending approval. Total: ${summary.netAmount.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })}`,
      link: `/dashboard/pending`,
      entityType: 'Invoice',
      entityId: invoice.id,
    },
  });

  return {
    success: true,
    invoiceId: invoice.id,
  };
}
