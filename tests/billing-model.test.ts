/**
 * Who an invoice is addressed to. The Sterling case: a partner that pays for
 * its client must be billed under its own name, like Globe, not the client's.
 */
import { BILLING_MODELS, billsToPartner, billingModelLabel, isBillingModel, partnerBillTo } from '@/lib/billing-model';

describe('billsToPartner', () => {
  it('bills the client only under DIRECT', () => {
    expect(billsToPartner('DIRECT')).toBe(false);
    expect(billsToPartner(null)).toBe(false);
    expect(billsToPartner(undefined)).toBe(false);
  });

  it('bills the partner under every other model, Globe-style', () => {
    expect(billsToPartner('GLOBE_INNOVE')).toBe(true);
    expect(billsToPartner('RCBC_CONSOLIDATED')).toBe(true);
    expect(billsToPartner('PARTNER_BILLED')).toBe(true);
  });
});

describe('partnerBillTo', () => {
  const sterling = {
    name: 'Sterling Bank of Asia',
    invoiceTo: 'Sterling Bank of Asia',
    attention: 'PAUL F. HERRERA',
    address: null,
    email: 'one@sba.test',
    emails: 'one@sba.test, two@sba.test',
  };

  it("uses the partner's Invoice To, attention and full recipient list", () => {
    expect(partnerBillTo(sterling)).toEqual({
      customerName: 'Sterling Bank of Asia',
      attention: 'PAUL F. HERRERA',
      customerAddress: '',
      customerEmails: 'one@sba.test, two@sba.test',
    });
  });

  it('falls back to the partner name, never the client, when Invoice To is blank', () => {
    expect(partnerBillTo({ ...sterling, invoiceTo: '  ' }).customerName).toBe('Sterling Bank of Asia');
    expect(partnerBillTo({ ...sterling, invoiceTo: null }).customerName).toBe('Sterling Bank of Asia');
  });

  it('falls back to the single email when the list is empty', () => {
    expect(partnerBillTo({ ...sterling, emails: null }).customerEmails).toBe('one@sba.test');
  });
});

describe('model list and labels', () => {
  it('offers the new model and rejects unknown ones', () => {
    expect(BILLING_MODELS).toContain('PARTNER_BILLED');
    expect(isBillingModel('PARTNER_BILLED')).toBe(true);
    expect(isBillingModel('MAGIC')).toBe(false);
  });

  it('labels every model in words, with a passthrough for unknowns', () => {
    for (const m of BILLING_MODELS) expect(billingModelLabel(m)).not.toBe(m);
    expect(billingModelLabel('WEIRD')).toBe('WEIRD');
  });
});
