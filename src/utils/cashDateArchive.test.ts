import test from 'node:test';
import assert from 'node:assert/strict';
import type { CashEntry } from '../types/shop';
import { computeCashSummary } from './shopLogic';
import {
  buildTurkeyMonthCalendarGrid,
  countCashEntriesByTurkeyDate,
  filterCashEntriesByDateRange,
  filterTodayCashEntries,
  formatDateKeyLongTr,
  formatDateKeyShortTr,
  formatTurkeyTime,
  getPresetDateRange,
  getTurkeyDateKey,
  normalizeDateRange,
} from './cashDateArchive';

function makeEntry(
  id: string,
  createdAt: string,
  type: 'Gelir' | 'Gider',
  amount: number
): CashEntry {
  return {
    id,
    ownerId: 'owner_test',
    type,
    category: type === 'Gelir' ? 'Teknik Servis' : 'Dükkan Gideri',
    description: `Kayıt ${id}`,
    amount,
    paymentMethod: 'Nakit',
    createdAt,
    updatedAt: createdAt,
  };
}

test('getTurkeyDateKey separates daily boundaries strictly by Europe/Istanbul (UTC+3)', () => {
  // 20:59:59 UTC is 23:59:59 Turkey time -> still Dec 28
  assert.equal(getTurkeyDateKey('2026-12-28T20:59:59.000Z'), '2026-12-28');
  assert.equal(formatTurkeyTime('2026-12-28T20:59:59.000Z'), '23:59');

  // 21:00:00 UTC is 00:00:00 Turkey time -> already Dec 29!
  assert.equal(getTurkeyDateKey('2026-12-28T21:00:00.000Z'), '2026-12-29');
  assert.equal(formatTurkeyTime('2026-12-28T21:00:00.000Z'), '00:00');
});

test('filterTodayCashEntries strictly excludes previous days and computes daily totals without past carry-over', () => {
  // Reference "now": 2026-12-29 14:00 Turkey time (11:00 UTC)
  const refNow = new Date('2026-12-29T11:00:00.000Z');

  const entries: CashEntry[] = [
    // Yesterday late night in Turkey (23:50 TR = 20:50 UTC on Dec 28) -> MUST NOT appear in today!
    makeEntry('yest_late', '2026-12-28T20:50:00.000Z', 'Gelir', 5000),
    // Last week -> MUST NOT appear in today!
    makeEntry('old_week', '2026-12-22T09:00:00.000Z', 'Gider', 1200),
    // Today early morning in Turkey (00:15 TR = 21:15 UTC on Dec 28) -> MUST appear in today!
    makeEntry('today_early', '2026-12-28T21:15:00.000Z', 'Gelir', 1500),
    // Today afternoon in Turkey (13:30 TR = 10:30 UTC on Dec 29) -> MUST appear in today!
    makeEntry('today_expense', '2026-12-29T10:30:00.000Z', 'Gider', 400),
  ];

  const todayOnly = filterTodayCashEntries(entries, refNow);
  assert.deepEqual(
    todayOnly.map((e) => e.id),
    ['today_early', 'today_expense']
  );

  const todaySummary = computeCashSummary(todayOnly);
  assert.equal(todaySummary.totalIncome, 1500);
  assert.equal(todaySummary.totalExpense, 400);
  assert.equal(todaySummary.netBalance, 1100);
});

test('getPresetDateRange produces accurate Turkey-timezone ranges for all presets including year rollover', () => {
  const refDec = new Date('2026-12-29T11:00:00.000Z'); // 2026-12-29 TR
  assert.deepEqual(getPresetDateRange('today', refDec), {
    startDate: '2026-12-29',
    endDate: '2026-12-29',
  });
  assert.deepEqual(getPresetDateRange('yesterday', refDec), {
    startDate: '2026-12-28',
    endDate: '2026-12-28',
  });
  assert.deepEqual(getPresetDateRange('last7days', refDec), {
    startDate: '2026-12-23',
    endDate: '2026-12-29',
  });
  assert.deepEqual(getPresetDateRange('thisMonth', refDec), {
    startDate: '2026-12-01',
    endDate: '2026-12-29',
  });
  assert.deepEqual(getPresetDateRange('lastMonth', refDec), {
    startDate: '2026-11-01',
    endDate: '2026-11-30',
  });

  // January -> lastMonth wraps cleanly to previous December
  const refJan = new Date('2027-01-05T10:00:00.000Z');
  assert.deepEqual(getPresetDateRange('lastMonth', refJan), {
    startDate: '2026-12-01',
    endDate: '2026-12-31',
  });
});

test('filterCashEntriesByDateRange normalizes reversed ranges and sums archive range accurately', () => {
  const entries: CashEntry[] = [
    makeEntry('nov_15', '2026-11-15T09:00:00.000Z', 'Gelir', 2000),
    makeEntry('dec_05', '2026-12-05T09:00:00.000Z', 'Gelir', 3000),
    makeEntry('dec_10', '2026-12-10T09:00:00.000Z', 'Gider', 750),
    makeEntry('dec_29', '2026-12-29T09:00:00.000Z', 'Gelir', 900),
  ];

  // Reversed dates auto-normalize cleanly
  const normalized = normalizeDateRange('2026-12-10', '2026-12-01');
  assert.deepEqual(normalized, { startDate: '2026-12-01', endDate: '2026-12-10' });

  const inRange = filterCashEntriesByDateRange(entries, {
    startDate: '2026-12-10',
    endDate: '2026-12-01',
  });
  assert.deepEqual(
    inRange.map((e) => e.id),
    ['dec_05', 'dec_10']
  );

  const summary = computeCashSummary(inRange);
  assert.equal(summary.totalIncome, 3000);
  assert.equal(summary.totalExpense, 750);
  assert.equal(summary.netBalance, 2250);

  const counts = countCashEntriesByTurkeyDate(entries);
  assert.equal(counts['2026-12-05'], 1);
  assert.equal(counts['2026-11-15'], 1);
});

test('buildTurkeyMonthCalendarGrid and Turkish date formatters produce Monday-first grids and labels', () => {
  const dec2026 = buildTurkeyMonthCalendarGrid(2026, 12);
  assert.ok(dec2026.length === 35 || dec2026.length === 42);
  const inMonth = dec2026.filter((c) => c.inCurrentMonth);
  assert.equal(inMonth.length, 31);
  assert.equal(inMonth[0].dateKey, '2026-12-01');
  assert.equal(inMonth[30].dateKey, '2026-12-31');

  assert.equal(formatDateKeyShortTr('2026-12-29'), '29.12.2026');
  assert.equal(formatDateKeyLongTr('2026-12-29'), '29 Aralık 2026 Salı');
});
