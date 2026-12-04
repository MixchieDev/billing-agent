/**
 * Two RCBC rosters, same fee rule, separate uploads and invoices. The rules
 * here decide which roster a request means, how its invoice lines read, and
 * why last year's untyped invoices still count as Payroll Service.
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
  it('treats a missing type as the original roster, so old callers keep working', () => {
    expect(parseRcbcBillingType(undefined)).toBe('PAYROLL_SERVICE');
    expect(parseRcbcBillingType(null)).toBe('PAYROLL_SERVICE');
    expect(parseRcbcBillingType('')).toBe('PAYROLL_SERVICE');
    expect(DEFAULT_RCBC_BILLING_TYPE).toBe('PAYROLL_SERVICE');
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
  it('names the rosters the way the team says them', () => {
    expect(rcbcBillingTypeLabel('PAYROLL_SERVICE')).toBe('Payroll Service');
    expect(rcbcBillingTypeLabel('PAYROLL_SUBSCRIPTION')).toBe('Payroll Subscription');
    expect(RCBC_BILLING_TYPES).toHaveLength(2);
  });

  it('keeps the invoice line as short as it always was, on both rosters', () => {
    // The PDF description column is narrow; a longer prefix wraps most names.
    expect(rcbcLineDescription('PAYROLL_SERVICE', 'Hopewell Sales')).toBe('Payroll - Hopewell Sales');
    expect(rcbcLineDescription('PAYROLL_SUBSCRIPTION', 'Hopewell Sales')).toBe('Payroll - Hopewell Sales');
  });
});

describe('rcbcInvoiceTypeWhere — the already-invoiced check', () => {
  it('lets Payroll Service match the untyped invoices issued before the split', () => {
    expect(rcbcInvoiceTypeWhere('PAYROLL_SERVICE')).toEqual({
      OR: [{ rcbcBillingType: null }, { rcbcBillingType: 'PAYROLL_SERVICE' }],
    });
  });

  it('keeps Payroll Subscription to its own invoices, so the service invoice never blocks it', () => {
    expect(rcbcInvoiceTypeWhere('PAYROLL_SUBSCRIPTION')).toEqual({ rcbcBillingType: 'PAYROLL_SUBSCRIPTION' });
  });
});
