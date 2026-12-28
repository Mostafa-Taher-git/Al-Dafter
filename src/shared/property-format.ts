import type {
  CellValue,
  DatabaseColumn,
  DatabaseDateFormat,
  DatabaseNumberFormat,
  DatabaseOptionSort,
  NotionOptionColor,
} from './types.js';

export const NOTION_OPTION_COLORS: ReadonlyArray<{ id: NotionOptionColor; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'gray', label: 'Gray' },
  { id: 'brown', label: 'Brown' },
  { id: 'orange', label: 'Orange' },
  { id: 'yellow', label: 'Yellow' },
  { id: 'green', label: 'Green' },
  { id: 'blue', label: 'Blue' },
  { id: 'purple', label: 'Purple' },
  { id: 'pink', label: 'Pink' },
  { id: 'red', label: 'Red' },
];

export const VALID_OPTION_COLORS = new Set<string>(NOTION_OPTION_COLORS.map((item) => item.id));

export const NOTION_BAR_COLORS: ReadonlyArray<{ id: NotionOptionColor; label: string }> = [
  { id: 'green', label: 'Green' },
  { id: 'blue', label: 'Blue' },
  { id: 'red', label: 'Red' },
  { id: 'orange', label: 'Orange' },
  { id: 'yellow', label: 'Yellow' },
  { id: 'purple', label: 'Purple' },
  { id: 'pink', label: 'Pink' },
  { id: 'gray', label: 'Gray' },
];

export interface NumberFormatMeta {
  id: DatabaseNumberFormat;
  label: string;
  symbol?: string;
  currency?: string;
  useCommas?: boolean;
  isPercent?: boolean;
  defaultDecimals?: number;
}

export const NUMBER_FORMAT_OPTIONS: ReadonlyArray<NumberFormatMeta> = [
  { id: 'number', label: 'Number' },
  { id: 'numberWithCommas', label: 'Number with commas', useCommas: true },
  { id: 'percent', label: 'Percent', isPercent: true },
  { id: 'usd', label: 'US Dollar', symbol: '$', currency: 'USD', useCommas: true, defaultDecimals: 2 },
  { id: 'eur', label: 'Euro', symbol: '€', currency: 'EUR', useCommas: true, defaultDecimals: 2 },
  { id: 'gbp', label: 'Pound', symbol: '£', currency: 'GBP', useCommas: true, defaultDecimals: 2 },
  { id: 'egp', label: 'Egyptian Pound', symbol: 'EGP ', currency: 'EGP', useCommas: true, defaultDecimals: 2 },
  { id: 'sar', label: 'Saudi Riyal', symbol: 'SAR ', currency: 'SAR', useCommas: true, defaultDecimals: 2 },
  { id: 'aed', label: 'UAE Dirham', symbol: 'AED ', currency: 'AED', useCommas: true, defaultDecimals: 2 },
  { id: 'jpy', label: 'Yen', symbol: '¥', currency: 'JPY', useCommas: true, defaultDecimals: 0 },
  { id: 'cny', label: 'Yuan', symbol: 'CN¥', currency: 'CNY', useCommas: true, defaultDecimals: 2 },
  { id: 'inr', label: 'Rupee', symbol: '₹', currency: 'INR', useCommas: true, defaultDecimals: 2 },
  { id: 'cad', label: 'Canadian Dollar', symbol: 'CA$', currency: 'CAD', useCommas: true, defaultDecimals: 2 },
  { id: 'aud', label: 'Australian Dollar', symbol: 'A$', currency: 'AUD', useCommas: true, defaultDecimals: 2 },
  { id: 'chf', label: 'Swiss Franc', symbol: 'CHF ', currency: 'CHF', useCommas: true, defaultDecimals: 2 },
  { id: 'brl', label: 'Real', symbol: 'R$', currency: 'BRL', useCommas: true, defaultDecimals: 2 },
  { id: 'krw', label: 'Won', symbol: '₩', currency: 'KRW', useCommas: true, defaultDecimals: 0 },
];

export const VALID_NUMBER_FORMATS = new Set<string>([
  'currency',
  ...NUMBER_FORMAT_OPTIONS.map((item) => item.id),
]);

export const DATE_FORMAT_OPTIONS: ReadonlyArray<{ id: DatabaseDateFormat; label: string; example: string }> = [
  { id: 'full', label: 'Full date', example: 'January 1, 2026' },
  { id: 'mdy', label: 'Month/Day/Year', example: '01/01/2026' },
  { id: 'dmy', label: 'Day/Month/Year', example: '01/01/2026' },
  { id: 'ymd', label: 'Year/Month/Day', example: '2026/01/01' },
  { id: 'relative', label: 'Relative', example: 'Today' },
];

export const VALID_DATE_FORMATS = new Set<string>(DATE_FORMAT_OPTIONS.map((item) => item.id));

/** Normalizes legacy `'currency'` to `'usd'`. */
export function normalizeNumberFormat(format?: string): DatabaseNumberFormat {
  if (!format) return 'number';
  if (format === 'currency') return 'usd';
  return VALID_NUMBER_FORMATS.has(format) ? (format as DatabaseNumberFormat) : 'number';
}

export function numberFormatLabel(format?: string): string {
  const normalized = normalizeNumberFormat(format);
  return NUMBER_FORMAT_OPTIONS.find((item) => item.id === normalized)?.label ?? 'Number';
}

export interface NumberFormatOptions {
  format?: DatabaseNumberFormat;
  decimalPlaces?: number;
}

/**
 * Formats a numeric value using Notion's exact conventions (e.g. `-$1,000,000.00`,
 * `$30,000.00`, `42.5%`, `1,234`). Accepts numbers or numeric strings.
 */
export function formatNotionNumber(value: unknown, options: NumberFormatOptions = {}): string {
  if (value === null || value === undefined || value === '') return '';
  const numeric = typeof value === 'number' ? value : Number(String(value).replace(/[$,%\s,]/g, ''));
  if (!Number.isFinite(numeric)) return String(value);

  const normalized = normalizeNumberFormat(options.format);
  const meta = NUMBER_FORMAT_OPTIONS.find((item) => item.id === normalized) ?? NUMBER_FORMAT_OPTIONS[0]!;
  const hasExplicitDecimals = typeof options.decimalPlaces === 'number'
    && Number.isInteger(options.decimalPlaces)
    && options.decimalPlaces >= 0
    && options.decimalPlaces <= 4;

  const isNeg = numeric < 0;
  const abs = Math.abs(numeric);
  const sign = isNeg ? '-' : '';

  if (meta.isPercent) {
    const formatted = hasExplicitDecimals
      ? abs.toLocaleString('en-US', { minimumFractionDigits: options.decimalPlaces, maximumFractionDigits: options.decimalPlaces })
      : abs.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return `${sign}${formatted}%`;
  }

  if (meta.symbol) {
    const decimals = hasExplicitDecimals ? options.decimalPlaces! : (meta.defaultDecimals ?? 2);
    const formatted = abs.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    return `${sign}${meta.symbol}${formatted}`;
  }

  if (meta.useCommas) {
    const formatted = hasExplicitDecimals
      ? abs.toLocaleString('en-US', { minimumFractionDigits: options.decimalPlaces, maximumFractionDigits: options.decimalPlaces })
      : abs.toLocaleString('en-US', { maximumFractionDigits: 4 });
    return `${sign}${formatted}`;
  }

  if (hasExplicitDecimals) {
    return `${sign}${abs.toFixed(options.decimalPlaces)}`;
  }
  return String(numeric);
}

/**
 * Computes progress fill percentage (0..100) for Notion's Number `Bar` and `Ring` displays.
 */
export function computeProgressPercent(value: unknown, divideBy = 100): number {
  const numeric = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[$,%\s,]/g, ''));
  if (!Number.isFinite(numeric)) return 0;
  const divisor = Number.isFinite(divideBy) && divideBy > 0 ? divideBy : 100;
  return Math.max(0, Math.min(100, (numeric / divisor) * 100));
}

/**
 * Formats a date cell according to Notion's Date format setting (`full` defaults
 * to `January 1, 2024`, matching Notion's table display).
 */
export function formatNotionDate(value: CellValue, format: DatabaseDateFormat = 'full'): string {
  if (value === null || value === undefined || value === '') return '';
  const raw = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(raw);
  if (Number.isNaN(date.getTime())) return '';

  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');

  if (format === 'mdy') return `${mm}/${dd}/${yyyy}`;
  if (format === 'dmy') return `${dd}/${mm}/${yyyy}`;
  if (format === 'ymd') return `${yyyy}/${mm}/${dd}`;
  if (format === 'relative') {
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const targetStart = new Date(yyyy, date.getMonth(), date.getDate()).getTime();
    const diffDays = Math.round((targetStart - todayStart) / 86_400_000);
    if (diffDays === 0) return 'Today';
    if (diffDays === -1) return 'Yesterday';
    if (diffDays === 1) return 'Tomorrow';
    if (diffDays > 1 && diffDays <= 7) return `In ${diffDays} days`;
    if (diffDays < -1 && diffDays >= -7) return `${Math.abs(diffDays)} days ago`;
  }
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

export function sortColumnOptions(options: readonly string[], sort?: DatabaseOptionSort): string[] {
  if (sort === 'asc') return [...options].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  if (sort === 'desc') return [...options].sort((a, b) => b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' }));
  return [...options];
}

const FALLBACK_TONES: ReadonlyArray<NotionOptionColor> = ['blue', 'purple', 'orange', 'green', 'pink', 'yellow', 'red', 'brown', 'gray'];

/**
 * Resolves the CSS class string for a Select / Multi-select / Status pill,
 * honoring explicit per-option color assignments (`column.optionColors`) first.
 */
export function resolveOptionToneClass(value: CellValue, optionColors?: Record<string, string>): string {
  const raw = String(value ?? '').trim();
  if (!raw) return 'status-empty';
  const slug = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const explicit = optionColors?.[raw];
  if (explicit && VALID_OPTION_COLORS.has(explicit)) {
    const tone = explicit === 'default' ? 'status-tone-gray' : `status-tone-${explicit}`;
    return slug ? `status-${slug} ${tone}` : tone;
  }
  let tone = '';
  if (['not-started', 'todo', 'to-do', 'backlog', 'open', 'draft', 'archived'].includes(slug)) tone = 'status-tone-gray';
  else if (['in-progress', 'doing', 'active', 'working', 'started'].includes(slug)) tone = 'status-tone-blue';
  else if (['done', 'completed', 'complete', 'paid', 'shipped', 'published', 'approved', 'investment', 'money'].includes(slug)) tone = 'status-tone-green';
  else if (['review', 'pending', 'waiting', 'on-hold', 'paused', 'home'].includes(slug)) tone = 'status-tone-yellow';
  else if (['blocked', 'overdue', 'urgent', 'cancelled', 'canceled', 'failed', 'error', 'food'].includes(slug)) tone = 'status-tone-red';
  else {
    let hash = 0;
    for (const ch of raw) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    tone = `status-tone-${FALLBACK_TONES[hash % FALLBACK_TONES.length] ?? 'gray'}`;
  }
  return slug ? `status-${slug} ${tone}` : tone;
}

export function optionColorCssVar(color?: string): string {
  switch (color) {
    case 'blue': return '#2383e2';
    case 'green': return '#448361';
    case 'red': return '#d44c47';
    case 'orange': return '#d9730d';
    case 'yellow': return '#cb912f';
    case 'purple': return '#9065b0';
    case 'pink': return '#c14c8a';
    case 'brown': return '#9f6b53';
    case 'gray': return '#787774';
    default: return '#448361';
  }
}

export function columnNumberFormatOptions(column: Pick<DatabaseColumn, 'format' | 'decimalPlaces'>): NumberFormatOptions {
  return { format: column.format, decimalPlaces: column.decimalPlaces };
}
