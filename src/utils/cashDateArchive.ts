import type { CashEntry } from '../types/shop';

export const TURKEY_TIME_ZONE = 'Europe/Istanbul';
const TURKEY_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

export type CashArchivePreset =
  | 'today'
  | 'yesterday'
  | 'last7days'
  | 'thisMonth'
  | 'lastMonth'
  | 'customDay'
  | 'customRange';

export interface CashDateRange {
  /** Inclusive YYYY-MM-DD in Europe/Istanbul timezone */
  startDate: string;
  /** Inclusive YYYY-MM-DD in Europe/Istanbul timezone */
  endDate: string;
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const TURKEY_MONTHS = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
] as const;

const TURKEY_WEEKDAYS = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_PATTERN.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Converts any ISO timestamp or Date object into a deterministic YYYY-MM-DD calendar date key
 * in Turkey timezone (Europe/Istanbul, permanent UTC+3).
 * Guarantees identical daily boundaries on every device regardless of OS timezone.
 */
export function getTurkeyDateKey(input: string | Date): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: TURKEY_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback below if Intl timezone data is unavailable in minimal runtimes
  }

  const shifted = new Date(date.getTime() + TURKEY_UTC_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/**
 * Formats an entry's createdAt timestamp as HH:mm in Turkey timezone (Europe/Istanbul).
 */
export function formatTurkeyTime(input: string | Date): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '';

  try {
    const parts = new Intl.DateTimeFormat('tr-TR', {
      timeZone: TURKEY_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const hour = parts.find((p) => p.type === 'hour')?.value;
    const minute = parts.find((p) => p.type === 'minute')?.value;
    if (hour && minute) return `${hour}:${minute}`;
  } catch {
    // Fallback below
  }

  const shifted = new Date(date.getTime() + TURKEY_UTC_OFFSET_MS);
  return `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

/**
 * Adds or subtracts whole calendar days to a YYYY-MM-DD key safely without DST drift.
 */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/**
 * Returns the number of days in a given year/month (month is 1..12).
 */
export function getDaysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

/**
 * Computes inclusive YYYY-MM-DD date ranges in Turkey timezone for every archive preset.
 */
export function getPresetDateRange(
  preset: Exclude<CashArchivePreset, 'customDay' | 'customRange'>,
  now: Date = new Date()
): CashDateRange {
  const todayKey = getTurkeyDateKey(now);
  const [y, m] = todayKey.split('-').map(Number);

  switch (preset) {
    case 'today':
      return { startDate: todayKey, endDate: todayKey };
    case 'yesterday': {
      const yest = shiftDateKey(todayKey, -1);
      return { startDate: yest, endDate: yest };
    }
    case 'last7days':
      return { startDate: shiftDateKey(todayKey, -6), endDate: todayKey };
    case 'thisMonth':
      return {
        startDate: `${y}-${pad2(m)}-01`,
        endDate: todayKey,
      };
    case 'lastMonth': {
      const prevYear = m === 1 ? y - 1 : y;
      const prevMonth = m === 1 ? 12 : m - 1;
      const lastDay = getDaysInMonth(prevYear, prevMonth);
      return {
        startDate: `${prevYear}-${pad2(prevMonth)}-01`,
        endDate: `${prevYear}-${pad2(prevMonth)}-${pad2(lastDay)}`,
      };
    }
  }
}

/**
 * Normalizes any custom start/end pair so startDate <= endDate.
 */
export function normalizeDateRange(startDate: string, endDate: string): CashDateRange {
  const validStart = isValidDateKey(startDate) ? startDate : '';
  const validEnd = isValidDateKey(endDate) ? endDate : '';
  if (!validStart && !validEnd) {
    const today = getTurkeyDateKey(new Date());
    return { startDate: today, endDate: today };
  }
  if (!validStart) return { startDate: validEnd, endDate: validEnd };
  if (!validEnd) return { startDate: validStart, endDate: validStart };
  return validStart <= validEnd
    ? { startDate: validStart, endDate: validEnd }
    : { startDate: validEnd, endDate: validStart };
}

/**
 * Filters cash entries strictly to those whose Turkey-timezone createdAt date falls inside [startDate..endDate].
 * Entries from previous/other days are NEVER included outside their own date bucket.
 */
export function filterCashEntriesByDateRange(
  entries: CashEntry[],
  range: CashDateRange
): CashEntry[] {
  const { startDate, endDate } = normalizeDateRange(range.startDate, range.endDate);
  return entries.filter((entry) => {
    const key = getTurkeyDateKey(entry.createdAt);
    return key.length > 0 && key >= startDate && key <= endDate;
  });
}

/**
 * Returns ONLY entries created on today's date in Turkey timezone (Europe/Istanbul).
 */
export function filterTodayCashEntries(entries: CashEntry[], now: Date = new Date()): CashEntry[] {
  return filterCashEntriesByDateRange(entries, getPresetDateRange('today', now));
}

/**
 * Counts how many cash entries exist per Turkey YYYY-MM-DD date key (used for calendar activity badges).
 */
export function countCashEntriesByTurkeyDate(entries: CashEntry[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) {
    const key = getTurkeyDateKey(entry.createdAt);
    if (!key) continue;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/**
 * Formats a YYYY-MM-DD key in clear Turkish long format (e.g. "29 Aralık 2026 Salı").
 */
export function formatDateKeyLongTr(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = TURKEY_WEEKDAYS[dt.getUTCDay()];
  const monthName = TURKEY_MONTHS[m - 1];
  return `${d} ${monthName} ${y} ${weekday}`;
}

/**
 * Formats a YYYY-MM-DD key in compact Turkish numeric format (e.g. "29.12.2026").
 */
export function formatDateKeyShortTr(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-');
  return `${d}.${m}.${y}`;
}

export function formatMonthYearTr(year: number, month1Based: number): string {
  const monthName = TURKEY_MONTHS[Math.max(0, Math.min(11, month1Based - 1))];
  return `${monthName} ${year}`;
}

export function formatRangeLabelTr(range: CashDateRange): string {
  const normalized = normalizeDateRange(range.startDate, range.endDate);
  if (normalized.startDate === normalized.endDate) {
    return formatDateKeyLongTr(normalized.startDate);
  }
  return `${formatDateKeyShortTr(normalized.startDate)} – ${formatDateKeyShortTr(normalized.endDate)}`;
}

export interface CalendarCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

/**
 * Builds a Monday-first 6-row (or 5-row) calendar grid for a given year and 1-based month.
 */
export function buildTurkeyMonthCalendarGrid(year: number, month1Based: number): CalendarCell[] {
  const firstDayOfMonth = new Date(Date.UTC(year, month1Based - 1, 1));
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startOffset = (firstDayOfMonth.getUTCDay() + 6) % 7;
  const daysInMonth = getDaysInMonth(year, month1Based);
  const totalCells = startOffset + daysInMonth <= 35 ? 35 : 42;

  const firstKey = `${year}-${pad2(month1Based)}-01`;
  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const delta = i - startOffset;
    const dateKey = shiftDateKey(firstKey, delta);
    const dayNumber = Number(dateKey.slice(8, 10));
    const inCurrentMonth = delta >= 0 && delta < daysInMonth;
    cells.push({ dateKey, dayNumber, inCurrentMonth });
  }
  return cells;
}
