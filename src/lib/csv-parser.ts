// CSV Parser utility for importing contracts and RCBC end-clients

export interface ParsedRow {
  data: Record<string, string>;
  rowIndex: number;
  errors: string[];
}

export interface ParseResult<T> {
  success: boolean;
  data: T[];
  errors: { row: number; message: string }[];
  totalRows: number;
  validRows: number;
  skippedRows: number;
}

// Parse CSV string into rows
export function parseCSV(csvContent: string): string[][] {
  const lines = csvContent.split(/\r?\n/);
  const rows: string[][] = [];

  for (const line of lines) {
    if (!line.trim()) continue;

    // Handle quoted fields with commas
    const row: string[] = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];

      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          // Escaped quote
          field += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        row.push(field.trim());
        field = '';
      } else {
        field += char;
      }
    }
    row.push(field.trim());
    rows.push(row);
  }

  return rows;
}

// Contract CSV parsing types
export interface ContractCSVRow {
  customerId: string;
  companyName: string;
  productType: string;
  partner: string;
  billingEntity: string;
  monthlyFee: number;
  paymentPlan?: string;
  contractStart?: Date;
  nextDueDate?: Date;
  status?: string;
  vatType?: string;
  billingType?: string;
  contactPerson?: string;
  email?: string;
  tin?: string;
  mobile?: string;
  remarks?: string;
}

// RCBC CSV parsing types
export interface RcbcClientCSVRow {
  name: string;
  employeeCount: number;
  ratePerEmployee: number;
  month: Date;
  isActive: boolean;
}

// Parse date from various formats
function parseDate(value: string): Date | null {
  if (!value || value.trim() === '') return null;

  // Try ISO format (YYYY-MM-DD or YYYY-MM)
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(value)) {
    const date = new Date(value + (value.length === 7 ? '-01' : ''));
    if (!isNaN(date.getTime())) return date;
  }

  // Try MM/DD/YYYY format
  const mdyMatch = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdyMatch) {
    const date = new Date(parseInt(mdyMatch[3]), parseInt(mdyMatch[1]) - 1, parseInt(mdyMatch[2]));
    if (!isNaN(date.getTime())) return date;
  }

  // Try as-is
  const date = new Date(value);
  if (!isNaN(date.getTime())) return date;

  return null;
}

// Parse number from string
function parseNumber(value: string): number {
  if (!value || value.trim() === '') return 0;
  const cleaned = value.replace(/[₱$,\s]/g, '');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

/**
 * A client name as it should be stored: no leading/trailing spaces, no
 * zero-width characters pasted in from a spreadsheet, inner runs of spaces
 * collapsed. "Candon " and "Candon" are the same client on the unique key.
 */
export function cleanName(value: string): string {
  return value.replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim();
}

// Parse boolean
function parseBoolean(value: string): boolean {
  if (!value) return true;
  const lower = value.toLowerCase().trim();
  return lower === 'true' || lower === 'yes' || lower === '1';
}

// Validate and parse Contracts CSV
export function parseContractsCSV(csvContent: string): ParseResult<ContractCSVRow> {
  const rows = parseCSV(csvContent);
  if (rows.length < 2) {
    return {
      success: false,
      data: [],
      errors: [{ row: 0, message: 'CSV must have at least a header row and one data row' }],
      totalRows: 0,
      validRows: 0,
      skippedRows: 0,
    };
  }

  const headers = rows[0].map(h => h.toLowerCase().trim());
  const result: ParseResult<ContractCSVRow> = {
    success: true,
    data: [],
    errors: [],
    totalRows: rows.length - 1,
    validRows: 0,
    skippedRows: 0,
  };

  // Required columns (customerId is optional — auto-generated if missing)
  const requiredColumns = ['companyname', 'producttype', 'partner', 'billingentity', 'monthlyfee'];
  const missingColumns = requiredColumns.filter(col => !headers.includes(col));
  if (missingColumns.length > 0) {
    result.success = false;
    result.errors.push({
      row: 0,
      message: `Missing required columns: ${missingColumns.join(', ')}`,
    });
    return result;
  }

  // Column index mapping
  const colIndex: Record<string, number> = {};
  headers.forEach((h, i) => {
    colIndex[h] = i;
  });

  // Parse data rows
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowErrors: string[] = [];

    // Skip empty rows
    if (row.every(cell => !cell.trim())) {
      result.skippedRows++;
      continue;
    }

    const getValue = (col: string): string => row[colIndex[col]] || '';

    const customerId = getValue('customerid');
    const companyName = getValue('companyname').trim();
    const productType = getValue('producttype');
    const partner = getValue('partner');
    const billingEntity = getValue('billingentity');
    const monthlyFee = parseNumber(getValue('monthlyfee'));

    // Validate required fields
    if (!companyName) rowErrors.push('Missing companyName');
    if (!productType) rowErrors.push('Missing productType');
    if (!partner) rowErrors.push('Missing partner');
    if (!billingEntity) rowErrors.push('Missing billingEntity');
    if (monthlyFee <= 0) rowErrors.push('Invalid monthlyFee');

    // Note: partner, billingEntity, and productType validation is done at the import route level
    // using actual database lookups and settings-backed types

    if (rowErrors.length > 0) {
      result.errors.push({ row: i + 1, message: rowErrors.join('; ') });
      result.skippedRows++;
      continue;
    }

    const contractRow: ContractCSVRow = {
      customerId,
      companyName,
      productType: productType.toUpperCase(),
      partner,
      billingEntity: billingEntity.toUpperCase(),
      monthlyFee,
      paymentPlan: getValue('paymentplan') || undefined,
      contractStart: parseDate(getValue('contractstart')) || undefined,
      nextDueDate: parseDate(getValue('nextduedate')) || undefined,
      status: getValue('status') || 'ACTIVE',
      vatType: getValue('vattype') || 'VAT',
      billingType: getValue('billingtype') || 'RECURRING',
      contactPerson: getValue('contactperson') || undefined,
      email: getValue('email') || undefined,
      tin: getValue('tin') || undefined,
      mobile: getValue('mobile') || undefined,
      remarks: getValue('remarks') || undefined,
    };

    result.data.push(contractRow);
    result.validRows++;
  }

  result.success = result.errors.length === 0 || result.validRows > 0;
  return result;
}

export interface RcbcParseOptions {
  /**
   * The month the file is for, used when the file carries no month column.
   * RCBC's own bill summary names the month only in the file name, so the
   * page passes the month selected on screen.
   */
  defaultMonth?: Date | null;
}

/** Which layout a header row belongs to, judged by the column names. */
export function detectRcbcCsvLayout(headers: string[]): 'template' | 'rcbc-summary' | null {
  const h = headers.map(x => x.toLowerCase().trim());
  if (h.includes('name') && h.includes('employeecount') && h.includes('rateperemployee')) return 'template';
  if (h.includes('company name') && (h.includes('no. of employees') || h.includes('employees')) &&
      (h.includes('net amount') || h.includes('rate'))) return 'rcbc-summary';
  return null;
}

/**
 * Validate and parse an RCBC end-client CSV. Two layouts are accepted:
 *
 * 1. The app's template: name, employeeCount, ratePerEmployee, month[, isActive].
 * 2. RCBC's monthly bill summary as it arrives: Count, Company Name,
 *    No. of Employees, Net Amount, VAT, Withholding Tax (2%), Total, ...
 *    The rate per employee is Net Amount ÷ employees (net of VAT), so each
 *    line reproduces the summary's net amount to the centavo. The TOTAL row
 *    and the Count column are ignored; the month comes from `defaultMonth`.
 */
export function parseRcbcClientsCSV(csvContent: string, options: RcbcParseOptions = {}): ParseResult<RcbcClientCSVRow> {
  const rows = parseCSV(csvContent);
  if (rows.length < 2) {
    return {
      success: false,
      data: [],
      errors: [{ row: 0, message: 'CSV must have at least a header row and one data row' }],
      totalRows: 0,
      validRows: 0,
      skippedRows: 0,
    };
  }

  const headers = rows[0].map(h => h.toLowerCase().trim());
  const result: ParseResult<RcbcClientCSVRow> = {
    success: true,
    data: [],
    errors: [],
    totalRows: rows.length - 1,
    validRows: 0,
    skippedRows: 0,
  };

  const layout = detectRcbcCsvLayout(headers);
  if (!layout) {
    result.success = false;
    result.errors.push({
      row: 0,
      message:
        'Unrecognised columns. Use the template (name, employeeCount, ratePerEmployee, month) ' +
        "or RCBC's bill summary (Company Name, No. of Employees, Net Amount). " +
        `Found: ${rows[0].join(', ')}`,
    });
    return result;
  }

  if (layout === 'rcbc-summary' && !options.defaultMonth) {
    result.success = false;
    result.errors.push({ row: 0, message: 'This file has no month column; pick the billing month on the page first.' });
    return result;
  }

  // Column index mapping
  const colIndex: Record<string, number> = {};
  headers.forEach((h, i) => {
    colIndex[h] = i;
  });

  // Parse data rows
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowErrors: string[] = [];

    // Skip empty rows
    if (row.every(cell => !cell.trim())) {
      result.skippedRows++;
      continue;
    }

    const getValue = (...cols: string[]): string => {
      for (const c of cols) if (colIndex[c] !== undefined && row[colIndex[c]]) return row[colIndex[c]];
      return '';
    };

    let name: string;
    let employeeCount: number;
    let ratePerEmployee: number;
    let month: Date | null;
    let isActive = true;

    if (layout === 'template') {
      name = cleanName(getValue('name'));
      // parseNumber, not parseInt: a spreadsheet exports 1,025 with the comma,
      // and parseInt would read it as 1 (December 2026: South Asialink, 1,024 short).
      employeeCount = Math.round(parseNumber(getValue('employeecount')));
      ratePerEmployee = parseNumber(getValue('rateperemployee'));
      const monthStr = getValue('month');
      month = monthStr ? parseDate(monthStr) : (options.defaultMonth ?? null);
      if (!month) rowErrors.push(`Invalid month format: ${monthStr}. Use YYYY-MM format.`);
      isActive = parseBoolean(getValue('isactive'));
    } else {
      name = cleanName(getValue('company name'));
      // The summary ends with a TOTAL row (no count, name "TOTAL:"); not a client.
      if (!name || /^total:?$/i.test(name)) {
        result.skippedRows++;
        continue;
      }
      employeeCount = Math.round(parseNumber(getValue('no. of employees', 'employees')));
      const rateCol = parseNumber(getValue('rate'));
      const net = parseNumber(getValue('net amount'));
      // Net of VAT per employee. Keep full precision so employees × rate
      // reproduces the summary's net amount exactly (e.g. 156.40 / 1.12).
      ratePerEmployee = rateCol > 0 ? rateCol : employeeCount > 0 ? net / employeeCount : 0;
      month = options.defaultMonth!;
    }

    // Validate required fields
    if (!name) rowErrors.push('Missing name');
    if (employeeCount <= 0) rowErrors.push('Invalid employee count');
    if (ratePerEmployee <= 0) rowErrors.push('Invalid rate per employee');

    if (rowErrors.length > 0) {
      result.errors.push({ row: i + 1, message: rowErrors.join('; ') });
      result.skippedRows++;
      continue;
    }

    result.data.push({ name, employeeCount, ratePerEmployee, month: month!, isActive });
    result.validRows++;
  }

  result.success = result.errors.length === 0 || result.validRows > 0;
  return result;
}

// Generate CSV template for contracts
export function generateContractsTemplate(): string {
  const headers = [
    'customerId',
    'companyName',
    'productType',
    'partner',
    'billingEntity',
    'monthlyFee',
    'paymentPlan',
    'contractStart',
    'nextDueDate',
    'status',
    'vatType',
    'billingType',
    'contactPerson',
    'email',
    'tin',
    'mobile',
    'remarks',
  ];

  const sampleRow = [
    'CUST001',
    'Sample Company Inc.',
    'ACCOUNTING',
    'Direct-YOWI',
    'YOWI',
    '15000',
    'Monthly',
    '2024-01-15',
    '2026-02-15',
    'ACTIVE',
    'VAT',
    'RECURRING',
    'John Doe',
    'john@sample.com',
    '123-456-789-000',
    '09171234567',
    'Sample remarks',
  ];

  return headers.join(',') + '\n' + sampleRow.join(',');
}

// Generate CSV template for RCBC end-clients
export function generateRcbcClientsTemplate(): string {
  const headers = ['name', 'employeeCount', 'ratePerEmployee', 'month', 'isActive'];
  const sampleRows = [
    ['ABC Corporation', '150', '75.00', '2026-01', 'true'],
    ['XYZ Holdings', '85', '75.00', '2026-01', 'true'],
  ];

  return headers.join(',') + '\n' + sampleRows.map(r => r.join(',')).join('\n');
}
