import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getRcbcMonthSummary, getRcbcAvailableMonths } from '@/lib/rcbc-billing';
import { parseRcbcBillingType, rcbcBillingTypeLabel } from '@/lib/rcbc-billing-type';

// GET - RCBC summary for a month, or the months a roster has data for.
// ?type= picks the roster (Payroll Service when omitted).
export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const month = searchParams.get('month');
    const billingType = parseRcbcBillingType(searchParams.get('type'));
    if (!billingType) {
      return NextResponse.json({ error: 'Unknown RCBC billing type' }, { status: 400 });
    }

    if (month) {
      const summary = await getRcbcMonthSummary(month, billingType);

      if (!summary) {
        return NextResponse.json(
          { error: `No RCBC ${rcbcBillingTypeLabel(billingType)} clients found for ${month}` },
          { status: 404 }
        );
      }

      return NextResponse.json(summary);
    } else {
      const months = await getRcbcAvailableMonths(billingType);
      return NextResponse.json({ months, billingType });
    }
  } catch (error) {
    console.error('Error fetching RCBC summary:', error);
    return NextResponse.json(
      { error: 'Failed to fetch RCBC summary' },
      { status: 500 }
    );
  }
}
