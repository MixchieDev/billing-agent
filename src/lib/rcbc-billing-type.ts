/**
 * The two RCBC rosters. Both are billed the same way — headcount × rate per
 * employee, consolidated into one invoice to RCBC per month — but they are
 * uploaded separately and invoiced separately, so a month normally ends with
 * two RCBC invoices. PAYROLL_SUBSCRIPTION is the roster that existed before
 * the split (every row and invoice from before then belongs to it);
 * PAYROLL_SERVICE was added empty in December 2026.
 */
export const RCBC_BILLING_TYPES = ['PAYROLL_SUBSCRIPTION', 'PAYROLL_SERVICE'] as const;
export type RcbcBillingTypeCode = (typeof RCBC_BILLING_TYPES)[number];
/** The original roster: what a request means when it names no roster at all. */
export const DEFAULT_RCBC_BILLING_TYPE: RcbcBillingTypeCode = 'PAYROLL_SUBSCRIPTION';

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

/**
 * One invoice line per end-client, worded exactly as before the split for
 * both rosters. The PDF's description column is narrow and RCBC rosters run
 * to ~180 clients, so a longer prefix would wrap most names onto two lines
 * and add pages. Which roster an invoice is for is said once, in the remarks
 * box, and recorded on the invoice itself (rcbcBillingType).
 */
export function rcbcLineDescription(_t: RcbcBillingTypeCode, clientName: string): string {
  return `Payroll - ${clientName}`;
}

/**
 * The invoice-side filter for "has this roster already been invoiced this
 * month?". Migration 010 stamps every pre-split invoice with the original
 * roster, but an untyped invoice is still read as that roster, never as the
 * new one, so the new roster's first invoice is never blocked by history.
 */
export function rcbcInvoiceTypeWhere(t: RcbcBillingTypeCode): { OR: { rcbcBillingType: RcbcBillingTypeCode | null }[] } | { rcbcBillingType: RcbcBillingTypeCode } {
  if (t === DEFAULT_RCBC_BILLING_TYPE) return { OR: [{ rcbcBillingType: null }, { rcbcBillingType: t }] };
  return { rcbcBillingType: t };
}
