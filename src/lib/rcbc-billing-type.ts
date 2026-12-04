/**
 * The two RCBC rosters. Both are billed the same way — headcount × rate per
 * employee, consolidated into one invoice to RCBC per month — but they are
 * uploaded separately and invoiced separately, so a month normally ends with
 * two RCBC invoices. PAYROLL_SERVICE is the roster that existed before the
 * split; rows and invoices from before then carry no type and are read as it.
 */
export const RCBC_BILLING_TYPES = ['PAYROLL_SERVICE', 'PAYROLL_SUBSCRIPTION'] as const;
export type RcbcBillingTypeCode = (typeof RCBC_BILLING_TYPES)[number];
export const DEFAULT_RCBC_BILLING_TYPE: RcbcBillingTypeCode = 'PAYROLL_SERVICE';

export function isRcbcBillingType(v: unknown): v is RcbcBillingTypeCode {
  return typeof v === 'string' && (RCBC_BILLING_TYPES as readonly string[]).includes(v);
}

/**
 * Reads a type from a query string, form field or JSON body. Missing means the
 * original roster, so callers written before the split keep working; a value
 * that is present but unknown is an error, never silently the default.
 */
export function parseRcbcBillingType(v: unknown): RcbcBillingTypeCode | null {
  if (v === undefined || v === null || v === '') return DEFAULT_RCBC_BILLING_TYPE;
  return isRcbcBillingType(v) ? v : null;
}

export function rcbcBillingTypeLabel(t: string): string {
  switch (t) {
    case 'PAYROLL_SERVICE': return 'Payroll Service';
    case 'PAYROLL_SUBSCRIPTION': return 'Payroll Subscription';
    default: return t;
  }
}

/** One invoice line per end-client; the prefix tells the two invoices apart on paper. */
export function rcbcLineDescription(t: RcbcBillingTypeCode, clientName: string): string {
  return `${rcbcBillingTypeLabel(t)} - ${clientName}`;
}

/**
 * The invoice-side filter for "has this roster already been invoiced this
 * month?". Invoices issued before the split have no type and were all Payroll
 * Service, so that roster must match NULL as well as its own value.
 */
export function rcbcInvoiceTypeWhere(t: RcbcBillingTypeCode): { OR: { rcbcBillingType: RcbcBillingTypeCode | null }[] } | { rcbcBillingType: RcbcBillingTypeCode } {
  if (t === 'PAYROLL_SERVICE') return { OR: [{ rcbcBillingType: null }, { rcbcBillingType: 'PAYROLL_SERVICE' }] };
  return { rcbcBillingType: t };
}
