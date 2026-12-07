/**
 * RCBC sends a monthly "Bill Summary" CSV (Count, Company Name, No. of
 * Employees, Net Amount, VAT, Withholding Tax, Total...). The roster import
 * must take that file as it arrives: rate = Net Amount ÷ employees, the
 * TOTAL row ignored, and the month taken from the page because the file
 * only names it in the file name.
 */
import { parseRcbcClientsCSV, detectRcbcCsvLayout } from '@/lib/csv-parser';

const SUMMARY = [
  'Count,Company Name,No. of Employees,Net Amount,VAT,Withholding Tax (2%),Total,Total(Net of Wtax)',
  '1,Alpha Trading (test),115,"16,058.93","1,927.07",321.18,"17,986.00","17,664.82"',
  '2,Beta Advertising (test),82,"11,450.71","1,374.09",229.01,"12,824.80","12,595.79"',
  '3,Gamma Power (test),28,"3,910.00",469.2,78.2,"4,379.20","4,301.00"',
  ',TOTAL:,225,"31,419.64","3,770.36",628.39,"35,190.00","34,561.61"',
  '',
].join('\n');

const DEC = new Date('2026-12-01');

describe('RCBC bill summary import', () => {
  it('recognises both layouts by their headers', () => {
    expect(detectRcbcCsvLayout(['name', 'employeeCount', 'ratePerEmployee', 'month'])).toBe('template');
    expect(detectRcbcCsvLayout(['Count', 'Company Name', 'No. of Employees', 'Net Amount'])).toBe('rcbc-summary');
    expect(detectRcbcCsvLayout(['foo', 'bar'])).toBeNull();
  });

  it('reads the summary as it arrives: three clients, TOTAL row ignored, month from the page', () => {
    const r = parseRcbcClientsCSV(SUMMARY, { defaultMonth: DEC });
    expect(r.success).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.data.map(d => d.name)).toEqual(['Alpha Trading (test)', 'Beta Advertising (test)', 'Gamma Power (test)']);
    expect(r.data.map(d => d.employeeCount)).toEqual([115, 82, 28]);
    expect(r.data.every(d => d.month.getTime() === DEC.getTime())).toBe(true);
  });

  it('derives a rate that reproduces the net amount to the centavo (₱156.40 ÷ 1.12)', () => {
    const r = parseRcbcClientsCSV(SUMMARY, { defaultMonth: DEC });
    for (const [d, net] of [[r.data[0], 16058.93], [r.data[1], 11450.71], [r.data[2], 3910.0]] as const) {
      expect(Math.round(d.employeeCount * d.ratePerEmployee * 100) / 100).toBe(net);
      expect(d.ratePerEmployee).toBeCloseTo(156.4 / 1.12, 2);
    }
  });

  it('refuses the summary when no month was chosen, in plain words', () => {
    const r = parseRcbcClientsCSV(SUMMARY, {});
    expect(r.success).toBe(false);
    expect(r.data).toEqual([]);
    expect(r.errors[0].message).toMatch(/month/i);
  });

  it('names the columns it found when it recognises neither layout', () => {
    const r = parseRcbcClientsCSV('Client,Headcount\nX,1\n');
    expect(r.success).toBe(false);
    expect(r.errors[0].message).toMatch(/Found: Client, Headcount/);
  });

  it('reads a headcount written with a thousands comma as the full number, not 1', () => {
    // December 2026: "1,025" was read as 1 and the roster came out 1,024 employees short.
    const r = parseRcbcClientsCSV('name,employeeCount,ratePerEmployee,month\n"Big Lender (test)","1,025",44.6428571429,2026-12\n');
    expect(r.data[0].employeeCount).toBe(1025);
    const s = parseRcbcClientsCSV('Company Name,No. of Employees,Net Amount\nBig Lender (test),"1,025","45,758.93"\n', { defaultMonth: DEC });
    expect(s.data[0].employeeCount).toBe(1025);
  });

  it('cleans names: stray spaces and invisible characters do not make a new client', () => {
    const r = parseRcbcClientsCSV('name,employeeCount,ratePerEmployee,month\n"Candon ",148,44.64,2026-12\n"M​acprod  Services",77,44.64,2026-12\n');
    expect(r.data.map(d => d.name)).toEqual(['Candon', 'Macprod Services']);
  });

  it('still reads the template layout, with the file month winning over the page month', () => {
    const r = parseRcbcClientsCSV('name,employeeCount,ratePerEmployee,month\nDelta (test),10,44.64,2026-11\n', { defaultMonth: DEC });
    expect(r.success).toBe(true);
    expect(r.data[0]).toMatchObject({ name: 'Delta (test)', employeeCount: 10, ratePerEmployee: 44.64 });
    expect(r.data[0].month.toISOString().slice(0, 7)).toBe('2026-11');
  });
});
