/**
 * Billing models: who an invoice is addressed to.
 *
 * DIRECT bills the client itself. Every other model bills the PARTNER — the
 * invoice's Bill To, Attention, address and recipients come from the partner
 * record, and the client's name appears only on the line items. Globe and RCBC
 * kept their own values because RCBC is also consolidated (one invoice for
 * many contracts); PARTNER_BILLED is the plain case — a partner such as a bank
 * that pays for its clients one invoice at a time, exactly like Globe does.
 */
export const BILLING_MODELS = ['DIRECT', 'GLOBE_INNOVE', 'RCBC_CONSOLIDATED', 'PARTNER_BILLED'] as const;
export type BillingModelCode = (typeof BILLING_MODELS)[number];

export function isBillingModel(v: unknown): v is BillingModelCode {
  return typeof v === 'string' && (BILLING_MODELS as readonly string[]).includes(v);
}

/** True when invoices for this partner's contracts are addressed to the partner, not the client. */
export function billsToPartner(model: string | null | undefined): boolean {
  return !!model && model !== 'DIRECT';
}

export function billingModelLabel(model: string): string {
  switch (model) {
    case 'DIRECT': return 'Direct — bill the client';
    case 'PARTNER_BILLED': return 'Bill to partner';
    case 'GLOBE_INNOVE': return 'Bill to partner (Globe / Innove)';
    case 'RCBC_CONSOLIDATED': return 'Bill to partner, consolidated (RCBC)';
    default: return model;
  }
}

export interface PartnerBillTo {
  name: string;
  invoiceTo: string | null;
  attention: string | null;
  address: string | null;
  email: string | null;
  emails: string | null;
}

/**
 * The Bill To block for an invoice addressed to a partner. "Invoice To" is the
 * legal name printed on the bill; when it is blank the partner's display name
 * stands in, so a new partner never ends up billed under the client's name.
 */
export function partnerBillTo(p: PartnerBillTo) {
  return {
    customerName: p.invoiceTo?.trim() || p.name,
    attention: p.attention,
    customerAddress: p.address || '',
    customerEmails: p.emails || p.email,
  };
}
