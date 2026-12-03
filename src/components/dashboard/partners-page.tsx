'use client';

import { useState, useEffect, useRef } from 'react';
import { RefreshCw, Edit, Building2, Mail, MapPin, User, FileText, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BILLING_MODELS, billingModelLabel } from '@/lib/billing-model';

interface EmailTemplate {
  id: string;
  name: string;
  isDefault: boolean;
}

interface Partner {
  id: string;
  code: string;
  name: string;
  invoiceTo: string | null;
  attention: string | null;
  address: string | null;
  email: string | null;
  emails: string | null;  // Comma-separated list of emails
  billingModel: string;
  companyId: string;
  emailTemplateId: string | null;
  followUpEnabled: boolean;
  company: {
    id: string;
    code: string;
    name: string;
  };
  emailTemplate?: EmailTemplate | null;
}

/** A partner being created has no id yet; everything else is the same form. */
type PartnerDraft = Omit<Partner, 'id' | 'company' | 'emailTemplate'> & {
  id?: string;
  company?: Partner['company'];
};

interface Company {
  id: string;
  code: string;
  name: string;
}

export interface PartnersPageInitialData {
  partners: Partner[];
  companies: Company[];
  emailTemplates: EmailTemplate[];
}

interface PartnersPageProps {
  initialData?: PartnersPageInitialData;
}

export function PartnersPage({ initialData }: PartnersPageProps = {}) {
  const [partners, setPartners] = useState<Partner[]>(initialData?.partners ?? []);
  const [companies, setCompanies] = useState<Company[]>(initialData?.companies ?? []);
  const [emailTemplates, setEmailTemplates] = useState<EmailTemplate[]>(initialData?.emailTemplates ?? []);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [editingPartner, setEditingPartner] = useState<PartnerDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const hasInitialData = useRef(!!initialData);

  const fetchPartners = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/partners');
      if (!res.ok) throw new Error('Failed to fetch partners');
      const data = await res.json();
      setPartners(data);
      setError(null);
    } catch (err) {
      setError('Failed to load partners');
    } finally {
      setLoading(false);
    }
  };

  const fetchCompanies = async () => {
    try {
      const res = await fetch('/api/companies');
      if (!res.ok) throw new Error('Failed to fetch companies');
      const data = await res.json();
      setCompanies(data);
    } catch (err) {
      console.error('Failed to load companies');
    }
  };

  const fetchEmailTemplates = async () => {
    try {
      const res = await fetch('/api/email-templates');
      if (!res.ok) throw new Error('Failed to fetch email templates');
      const data = await res.json();
      setEmailTemplates(data);
    } catch (err) {
      console.error('Failed to load email templates');
    }
  };

  useEffect(() => {
    // Skip initial fetch if server already seeded us with data.
    if (hasInitialData.current) {
      hasInitialData.current = false;
      return;
    }
    fetchPartners();
    fetchCompanies();
    fetchEmailTemplates();
  }, []);

  /** A draft with no id is a new partner; the same form serves both. */
  const startNewPartner = () => {
    if (!companies.length) {
      alert('Add a billing entity first — a partner has to belong to one.');
      return;
    }
    setEditingPartner({
      code: '',
      name: '',
      invoiceTo: null,
      attention: null,
      address: null,
      email: null,
      emails: null,
      billingModel: 'DIRECT',
      companyId: companies[0].id,
      emailTemplateId: null,
      followUpEnabled: true,
    });
  };

  const handleSave = async () => {
    if (!editingPartner) return;
    const isNew = !editingPartner.id;

    // Turning the switch means "from now on". Whether the clients already on
    // this partner's books change too is the user's call, asked plainly.
    let applyToExisting = false;
    const before = partners.find((p) => p.id === editingPartner.id);
    if (!isNew && before && before.followUpEnabled !== editingPartner.followUpEnabled) {
      applyToExisting = window.confirm(
        editingPartner.followUpEnabled
          ? `Also switch automated follow-ups ON for ${before.code}'s existing contracts and open invoices?\n\n` +
              `OK applies it to everything now. Cancel changes only what is created from here on.`
          : `Also switch automated follow-ups OFF for ${before.code}'s existing contracts and open invoices?\n\n` +
              `OK stops the ladder chasing them now. Cancel changes only what is created from here on.`
      );
    }

    try {
      setSaving(true);
      const res = await fetch(isNew ? '/api/partners' : `/api/partners/${editingPartner.id}`, {
        method: isNew ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...editingPartner, applyToExisting }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save');
      }

      if (data.applied) {
        alert(
          `Updated ${data.applied.contracts} contract${data.applied.contracts === 1 ? '' : 's'} ` +
            `and ${data.applied.invoices} open invoice${data.applied.invoices === 1 ? '' : 's'}.`
        );
      }

      await fetchPartners();
      setEditingPartner(null);
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const getBillingModelLabel = billingModelLabel;

  if (loading && partners.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error && partners.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-red-500">
        {error}
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Partners</h2>
          <p className="text-sm text-muted-foreground">
            Manage billing partners and their contact information
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={fetchPartners} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button onClick={startNewPartner}>
            <Plus className="mr-2 h-4 w-4" />
            Add Partner
          </Button>
        </div>
      </div>

      {/* Partners Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {partners.map((partner) => (
          <div
            key={partner.id}
            className="rounded-lg border bg-card p-5 shadow-sm hover:shadow-md transition-shadow"
          >
            <div className="flex items-start justify-between">
              <div>
                <span className="inline-flex items-center rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-800">
                  {partner.code}
                </span>
                <h3 className="mt-2 font-semibold text-foreground">{partner.name}</h3>
                {!partner.followUpEnabled && (
                  <span className="mt-1 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    followed up manually
                  </span>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditingPartner(partner)}
              >
                <Edit className="h-4 w-4" />
              </Button>
            </div>

            <div className="mt-4 space-y-2 text-sm">
              {partner.invoiceTo && (
                <div className="flex items-start gap-2 text-muted-foreground">
                  <Building2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span>{partner.invoiceTo}</span>
                </div>
              )}
              {partner.attention && (
                <div className="flex items-start gap-2 text-muted-foreground">
                  <User className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span>{partner.attention}</span>
                </div>
              )}
              {(partner.emails || partner.email) && (
                <div className="flex items-start gap-2 text-muted-foreground">
                  <Mail className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span className="break-all">{partner.emails || partner.email}</span>
                </div>
              )}
              {partner.address && (
                <div className="flex items-start gap-2 text-muted-foreground">
                  <MapPin className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span className="line-clamp-2">{partner.address}</span>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-col gap-2 border-t pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  {getBillingModelLabel(partner.billingModel)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {partner.company?.code}
                </span>
              </div>
              {partner.emailTemplate && (
                <div className="flex items-center gap-1 text-xs text-blue-600">
                  <FileText className="h-3 w-3" />
                  <span>{partner.emailTemplate.name}</span>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Create / edit modal */}
      {editingPartner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-lg rounded-lg bg-card p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-foreground">
              {editingPartner.id ? `Edit Partner: ${editingPartner.code}` : 'New Partner'}
            </h3>

            <div className="mt-4 max-h-[70vh] space-y-4 overflow-y-auto pr-1">
              {/* The code is how contracts and CSV imports name this partner, so
                  it is fixed once the partner exists. */}
              {!editingPartner.id && (
                <div>
                  <label className="block text-sm font-medium text-foreground">
                    Code
                  </label>
                  <input
                    type="text"
                    value={editingPartner.code}
                    onChange={(e) =>
                      setEditingPartner({ ...editingPartner, code: e.target.value })
                    }
                    placeholder="e.g. Maybank"
                    className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Short name used on contracts, imports and exports. It cannot be changed later.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-foreground">
                  Name
                </label>
                <input
                  type="text"
                  value={editingPartner.name}
                  onChange={(e) =>
                    setEditingPartner({ ...editingPartner, name: e.target.value })
                  }
                  className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground">
                  Invoice To (Company Name)
                </label>
                <input
                  type="text"
                  value={editingPartner.invoiceTo || ''}
                  onChange={(e) =>
                    setEditingPartner({ ...editingPartner, invoiceTo: e.target.value })
                  }
                  className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground">
                  Attention (Contact Person)
                </label>
                <input
                  type="text"
                  value={editingPartner.attention || ''}
                  onChange={(e) =>
                    setEditingPartner({ ...editingPartner, attention: e.target.value })
                  }
                  className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground">
                  Email(s)
                </label>
                <textarea
                  value={editingPartner.emails || editingPartner.email || ''}
                  onChange={(e) =>
                    setEditingPartner({
                      ...editingPartner,
                      emails: e.target.value,
                      email: e.target.value.split(',')[0]?.trim() || null
                    })
                  }
                  rows={2}
                  className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                  placeholder="billing@example.com, accounts@example.com"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Separate multiple emails with commas
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground">
                  Address
                </label>
                <textarea
                  value={editingPartner.address || ''}
                  onChange={(e) =>
                    setEditingPartner({ ...editingPartner, address: e.target.value })
                  }
                  rows={2}
                  className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground">
                  Billing Entity
                </label>
                <select
                  value={editingPartner.companyId}
                  onChange={(e) =>
                    setEditingPartner({ ...editingPartner, companyId: e.target.value })
                  }
                  className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  {companies.map((company) => (
                    <option key={company.id} value={company.id}>
                      {company.code} - {company.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground">
                  Billing Model
                </label>
                <select
                  value={editingPartner.billingModel}
                  onChange={(e) =>
                    setEditingPartner({ ...editingPartner, billingModel: e.target.value })
                  }
                  className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  {BILLING_MODELS.map((m) => (
                    <option key={m} value={m}>{billingModelLabel(m)}</option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">
                  {editingPartner.billingModel === 'DIRECT'
                    ? 'Invoices are addressed to each client.'
                    : 'Invoices are addressed to this partner — its Invoice To, Attention, address and emails above. The client appears on the line item only.'}
                </p>
              </div>

              <div className="rounded-md border border-border p-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 cursor-pointer accent-primary"
                    checked={editingPartner.followUpEnabled}
                    onChange={(e) =>
                      setEditingPartner({ ...editingPartner, followUpEnabled: e.target.checked })
                    }
                  />
                  <span className="text-sm">
                    <span className="font-medium text-foreground">
                      Include this partner in automated follow-ups
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Off means its bills are chased by hand, the way RCBC&apos;s consolidated
                      bills are: new contracts under this partner start with follow-up off, and
                      the reminder ladder leaves its consolidated bills alone. You can still send
                      a reminder yourself from the Follow-up Queue.
                    </span>
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground">
                  Email Template
                </label>
                <select
                  value={editingPartner.emailTemplateId || ''}
                  onChange={(e) =>
                    setEditingPartner({ ...editingPartner, emailTemplateId: e.target.value || null })
                  }
                  className="mt-1 block w-full rounded-md border border-border px-3 py-2 shadow-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">Use Default Template</option>
                  {emailTemplates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name} {template.isDefault ? '(Default)' : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">
                  Select a custom email template for invoices sent to this partner
                </p>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setEditingPartner(null)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button onClick={handleSave} disabled={saving}>
                {saving
                  ? 'Saving...'
                  : editingPartner.id
                    ? 'Save Changes'
                    : 'Create Partner'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
