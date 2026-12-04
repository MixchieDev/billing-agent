/**
 * Two RCBC rosters, same fee rule, separate uploads and invoices. The rules
 * here decide which roster a request means, how its invoice lines read, and
 * why an untyped old invoice still counts as the original roster — which is
 * Payroll SUBSCRIPTION, the one the team had been uploading all along.
 */
import {
  RCBC_BILLING_TYPES,
  DEFAULT_RCBC_BILLING_TYPE,
  isRcbcBillingType,
  parseRcbcBillingType,
  rcbcBillingTypeLabel,
  rcbcLineDescription,
  rcbcInvoiceTypeWhere,
} from '@/lib/rcbc-billing-type';

describe('parseRcbcBillingType', () => {
  it('treats a missing type as the original roster (Payroll Subscription), so old callers keep working', () => {
    expect(DEFAULT_RCBC_BILLING_TYPE).toBe('PAYROLL_SUBSCRIPTION');
    expect(parseRcbcBillingType(undefined)).toBe('PAYROLL_SUBSCRIPTION');
    expect(parseRcbcBillingType(null)).toBe('PAYROLL_SUBSCRIPTION');
    expect(parseRcbcBillingType('')).toBe('PAYROLL_SUBSCRIPTION');
  });

  it('accepts both rosters', () => {
    expect(parseRcbcBillingType('PAYROLL_SERVICE')).toBe('PAYROLL_SERVICE');
    expect(parseRcbcBillingType('PAYROLL_SUBSCRIPTION')).toBe('PAYROLL_SUBSCRIPTION');
  });

  it('refuses an unknown value instead of quietly defaulting', () => {
    expect(parseRcbcBillingType('PAYROLL')).toBeNull();
    expect(parseRcbcBillingType('subscription')).toBeNull();
    expect(isRcbcBillingType(42)).toBe(false);
  });
});

describe('labels and line descriptions', () => {
  it('names the rosters the way the team says them, original roster first', () => {
    expect(RCBC_BILLING_TYPES).toEqual(['PAYROLL_SUBSCRIPTION', 'PAYROLL_SERVICE']);
    expect(rcbcBillingTypeLabel('PAYROLL_SERVICE')).toBe('Payroll Service');
    expect(rcbcBillingTypeLabel('PAYROLL_SUBSCRIPTION')).toBe('Payroll Subscription');
  });

  it('keeps the invoice line as short as it always was, on both rosters', () => {
    // The PDF description column is narrow; a longer prefix wraps most names.
    expect(rcbcLineDescription('PAYROLL_SERVICE', 'Hopewell Sales')).toBe('Payroll - Hopewell Sales');
    expect(rcbcLineDescription('PAYROLL_SUBSCRIPTION', 'Hopewell Sales')).toBe('Payroll - Hopewell Sales');
  });
});

describe('rcbcInvoiceTypeWhere — the already-invoiced check', () => {
  it('lets the original roster match any untyped invoice issued before the split', () => {
    expect(rcbcInvoiceTypeWhere('PAYROLL_SUBSCRIPTION')).toEqual({
      OR: [{ rcbcBillingType: null }, { rcbcBillingType: 'PAYROLL_SUBSCRIPTION' }],
    });
  });

  it('keeps the new roster to its own invoices, so history never blocks its first invoice', () => {
    expect(rcbcInvoiceTypeWhere('PAYROLL_SERVICE')).toEqual({ rcbcBillingType: 'PAYROLL_SERVICE' });
  });
});
