import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { ModalSheet } from '../ModalSheet';
import {
  CASH_CATEGORIES,
  PAYMENT_METHODS,
  computeCashSummary,
  formatTRY,
  validateCashEntryInput,
} from '../../utils/shopLogic';
import {
  buildTurkeyMonthCalendarGrid,
  countCashEntriesByTurkeyDate,
  filterCashEntriesByDateRange,
  formatDateKeyLongTr,
  formatDateKeyShortTr,
  formatMonthYearTr,
  formatRangeLabelTr,
  formatTurkeyTime,
  getPresetDateRange,
  getTurkeyDateKey,
  normalizeDateRange,
  type CashArchivePreset,
  type CashDateRange,
} from '../../utils/cashDateArchive';
import type {
  CashCategory,
  CashEntry,
  CashType,
  PaymentMethod,
} from '../../types/shop';

interface KasaViewProps {
  entries: CashEntry[];
  onAddEntry: (input: {
    type: CashType;
    category: CashCategory;
    description: string;
    amount: number;
    paymentMethod: PaymentMethod;
  }) => Promise<unknown>;
  onUpdateEntry?: (
    existing: CashEntry,
    input: {
      type: CashType;
      category: CashCategory;
      description: string;
      amount: number;
      paymentMethod: PaymentMethod;
    }
  ) => Promise<unknown>;
  onDeleteEntry: (id: string) => Promise<void>;
  onRefresh?: () => Promise<void>;
  isRefreshing?: boolean;
}

const WEEKDAY_HEADERS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;

const PRESET_BUTTONS: Array<{
  key: Exclude<CashArchivePreset, 'customDay'>;
  label: string;
}> = [
  { key: 'today', label: 'Bugün' },
  { key: 'yesterday', label: 'Dün' },
  { key: 'last7days', label: 'Son 7 Gün' },
  { key: 'thisMonth', label: 'Bu Ay' },
  { key: 'lastMonth', label: 'Geçen Ay' },
  { key: 'customRange', label: 'Tarih Aralığı Seç' },
];

export const KasaView: React.FC<KasaViewProps> = ({
  entries,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onRefresh,
  isRefreshing = false,
}) => {
  // Always synchronized to Turkey timezone (Europe/Istanbul) so midnight rollover works identically on every device
  const [todayKey, setTodayKey] = useState<string>(() => getTurkeyDateKey(new Date()));

  useEffect(() => {
    const syncToday = () => {
      const next = getTurkeyDateKey(new Date());
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncToday, 60_000);
    window.addEventListener('focus', syncToday);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncToday);
    };
  }, []);

  // View mode: default is strictly TODAY only; archive opens on "Geçmiş Kasa Kayıtları"
  const [viewMode, setViewMode] = useState<'today' | 'archive'>('today');
  const [archivePreset, setArchivePreset] = useState<CashArchivePreset>('yesterday');
  const [archiveRange, setArchiveRange] = useState<CashDateRange>(() =>
    getPresetDateRange('yesterday')
  );
  const [rangePickStep, setRangePickStep] = useState<'start' | 'end'>('start');

  // Calendar visible month/year
  const [calYear, setCalYear] = useState<number>(() => Number(todayKey.slice(0, 4)));
  const [calMonth, setCalMonth] = useState<number>(() => Number(todayKey.slice(5, 7)));

  const [typeFilter, setTypeFilter] = useState<'Tümü' | CashType>('Tümü');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CashEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [type, setType] = useState<CashType>('Gelir');
  const [category, setCategory] = useState<CashCategory>('Teknik Servis');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Nakit');
  const [formError, setFormError] = useState<string | null>(null);

  const activeRange: CashDateRange = useMemo(() => {
    if (viewMode === 'today') {
      return { startDate: todayKey, endDate: todayKey };
    }
    return normalizeDateRange(archiveRange.startDate, archiveRange.endDate);
  }, [archiveRange.endDate, archiveRange.startDate, todayKey, viewMode]);

  const isMultiDayRange = activeRange.startDate !== activeRange.endDate;

  // Strictly isolate visible entries & totals to the active Turkey-timezone date/range
  const periodEntries = useMemo(
    () => filterCashEntriesByDateRange(entries, activeRange),
    [activeRange, entries]
  );

  const summary = useMemo(() => computeCashSummary(periodEntries), [periodEntries]);

  const filtered = useMemo(() => {
    if (typeFilter === 'Tümü') return periodEntries;
    return periodEntries.filter((e) => e.type === typeFilter);
  }, [periodEntries, typeFilter]);

  // Activity map for calendar dots (counts entries per Turkey calendar day across full archive)
  const entryCountsByDate = useMemo(() => countCashEntriesByTurkeyDate(entries), [entries]);

  const calendarCells = useMemo(
    () => buildTurkeyMonthCalendarGrid(calYear, calMonth),
    [calMonth, calYear]
  );

  const focusCalendarOnDateKey = (dateKey: string) => {
    const y = Number(dateKey.slice(0, 4));
    const m = Number(dateKey.slice(5, 7));
    if (y > 2000 && m >= 1 && m <= 12) {
      setCalYear(y);
      setCalMonth(m);
    }
  };

  const openArchiveView = () => {
    const yesterdayRange = getPresetDateRange('yesterday');
    setArchivePreset('yesterday');
    setArchiveRange(yesterdayRange);
    setRangePickStep('start');
    setTypeFilter('Tümü');
    setConfirmDeleteId(null);
    focusCalendarOnDateKey(yesterdayRange.startDate);
    setViewMode('archive');
  };

  const backToTodayView = () => {
    setTypeFilter('Tümü');
    setConfirmDeleteId(null);
    setViewMode('today');
  };

  const handleSelectPreset = (preset: Exclude<CashArchivePreset, 'customDay'>) => {
    setConfirmDeleteId(null);
    if (preset === 'customRange') {
      setArchivePreset('customRange');
      setRangePickStep('start');
      return;
    }
    const nextRange = getPresetDateRange(preset);
    setArchivePreset(preset);
    setArchiveRange(nextRange);
    setRangePickStep('start');
    focusCalendarOnDateKey(nextRange.endDate);
  };

  const handleCalendarDayClick = (dateKey: string) => {
    setConfirmDeleteId(null);
    focusCalendarOnDateKey(dateKey);
    if (archivePreset === 'customRange') {
      if (rangePickStep === 'start') {
        setArchiveRange({ startDate: dateKey, endDate: dateKey });
        setRangePickStep('end');
      } else {
        setArchiveRange((prev) => normalizeDateRange(prev.startDate, dateKey));
        setRangePickStep('start');
      }
      return;
    }

    setArchivePreset(dateKey === todayKey ? 'today' : 'customDay');
    setArchiveRange({ startDate: dateKey, endDate: dateKey });
  };

  const stepCalendarMonth = (delta: number) => {
    let nextMonth = calMonth + delta;
    let nextYear = calYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setCalYear(nextYear);
    setCalMonth(nextMonth);
  };

  const openAddModal = (initialType: CashType) => {
    setEditingEntry(null);
    setType(initialType);
    setCategory(initialType === 'Gelir' ? 'Teknik Servis' : 'Toptancı / Parça');
    setDescription('');
    setAmount('');
    setPaymentMethod('Nakit');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditModal = (entry: CashEntry) => {
    setEditingEntry(entry);
    setType(entry.type);
    setCategory(entry.category);
    setDescription(entry.description);
    setAmount(String(entry.amount));
    setPaymentMethod(entry.paymentMethod);
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCashEntryInput({
      type,
      description,
      amount: Number(amount),
    });
    if (!check.valid) {
      setFormError(check.error ?? 'Lütfen geçerli bir tutar ve açıklama girin.');
      return;
    }
    if (editingEntry && onUpdateEntry) {
      await onUpdateEntry(editingEntry, {
        type,
        category,
        description,
        amount: Number(amount),
        paymentMethod,
      });
    } else {
      await onAddEntry({
        type,
        category,
        description,
        amount: Number(amount),
        paymentMethod,
      });
    }
    setIsFormOpen(false);
    setEditingEntry(null);
  };

  const activeRangeLabel = formatRangeLabelTr(activeRange);

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-14">
      {/* Top Daily / Archive Mode Header */}
      <section className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        {viewMode === 'today' ? (
          <>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>Bugünkü Kasa</span>
              </div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {formatDateKeyLongTr(todayKey)}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {onRefresh && (
                <button
                  type="button"
                  onClick={() => void onRefresh()}
                  disabled={isRefreshing}
                  aria-label="Kasa kayıtlarını yenile"
                  className="inline-flex items-center justify-center min-w-[42px] min-h-[42px] rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-60 transition"
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                </button>
              )}
              <button
                type="button"
                onClick={openArchiveView}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-xs sm:text-sm font-semibold hover:bg-sky-100 active:scale-[0.98] transition whitespace-nowrap"
              >
                <History className="w-4 h-4 shrink-0" />
                Geçmiş Kasa Kayıtları
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={backToTodayView}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 active:scale-[0.98] transition whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                Bugünkü Kasa
              </button>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-sky-700 uppercase tracking-wide">
                  Geçmiş Kasa Kayıtları
                </div>
                <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {activeRangeLabel}
                </div>
              </div>
            </div>

            {onRefresh && (
              <button
                type="button"
                onClick={() => void onRefresh()}
                disabled={isRefreshing}
                aria-label="Arşivi yenile"
                className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-60 transition"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </>
        )}
      </section>

      {/* Archive Date Picker & Presets Panel */}
      {viewMode === 'archive' && (
        <section
          aria-label="Tarih Seçimi ve Arşiv Filtreleri"
          className="mb-5 rounded-2xl bg-white border border-slate-200/90 p-4 space-y-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
        >
          {/* Quick Presets */}
          <div className="flex flex-wrap gap-1.5">
            {PRESET_BUTTONS.map((btn) => {
              const isSelected = archivePreset === btn.key;
              return (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => handleSelectPreset(btn.key)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold transition whitespace-nowrap ${
                    isSelected
                      ? 'bg-sky-700 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          {/* Custom Date Range Pickers when "Tarih Aralığı Seç" is active */}
          {archivePreset === 'customRange' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-sky-50/70 border border-sky-200/80">
              <div>
                <label
                  htmlFor="kasa-range-start"
                  className="block text-[11px] font-bold text-sky-900 mb-1"
                >
                  Başlangıç Tarihi
                </label>
                <input
                  id="kasa-range-start"
                  type="date"
                  value={archiveRange.startDate}
                  max={todayKey}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    if (!nextStart) return;
                    setArchiveRange((prev) => normalizeDateRange(nextStart, prev.endDate));
                    focusCalendarOnDateKey(nextStart);
                  }}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-200 bg-white text-sm font-semibold text-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="kasa-range-end"
                  className="block text-[11px] font-bold text-sky-900 mb-1"
                >
                  Bitiş Tarihi
                </label>
                <input
                  id="kasa-range-end"
                  type="date"
                  value={archiveRange.endDate}
                  max={todayKey}
                  onChange={(e) => {
                    const nextEnd = e.target.value;
                    if (!nextEnd) return;
                    setArchiveRange((prev) => normalizeDateRange(prev.startDate, nextEnd));
                    focusCalendarOnDateKey(nextEnd);
                  }}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-200 bg-white text-sm font-semibold text-slate-900"
                />
              </div>
              <p className="sm:col-span-2 text-[11px] text-sky-800">
                Yukarıdan tarih seçebilir veya aşağıdaki takvimden{' '}
                <span className="font-bold">
                  {rangePickStep === 'start' ? 'başlangıç gününe' : 'bitiş gününe'}
                </span>{' '}
                dokunabilirsiniz.
              </p>
            </div>
          )}

          {/* Interactive Monthly Turkish Calendar */}
          <div className="rounded-xl border border-slate-200/80 p-3 bg-slate-50/50">
            <div className="flex items-center justify-between mb-2.5">
              <button
                type="button"
                onClick={() => stepCalendarMonth(-1)}
                aria-label="Önceki ay"
                className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm font-bold text-slate-900">
                {formatMonthYearTr(calYear, calMonth)}
              </div>
              <button
                type="button"
                onClick={() => stepCalendarMonth(1)}
                aria-label="Sonraki ay"
                className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center mb-1">
              {WEEKDAY_HEADERS.map((wd) => (
                <div
                  key={wd}
                  className="text-[11px] font-bold text-slate-500 py-1 select-none"
                >
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => {
                const isStart = cell.dateKey === activeRange.startDate;
                const isEnd = cell.dateKey === activeRange.endDate;
                const isInRange =
                  cell.dateKey >= activeRange.startDate && cell.dateKey <= activeRange.endDate;
                const isTodayCell = cell.dateKey === todayKey;
                const count = entryCountsByDate[cell.dateKey] ?? 0;

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => handleCalendarDayClick(cell.dateKey)}
                    aria-label={`${formatDateKeyLongTr(cell.dateKey)}${count > 0 ? `, ${count} kasa kaydı` : ''}`}
                    className={`relative min-h-[38px] rounded-lg text-xs font-semibold flex flex-col items-center justify-center transition ${
                      isStart || isEnd
                        ? 'bg-sky-700 text-white shadow-xs'
                        : isInRange
                          ? 'bg-sky-100 text-sky-900'
                          : cell.inCurrentMonth
                            ? 'bg-white text-slate-800 hover:bg-slate-100 border border-slate-200/60'
                            : 'bg-transparent text-slate-400 hover:bg-slate-100/70'
                    } ${isTodayCell && !isStart && !isEnd ? 'ring-1 ring-sky-500' : ''}`}
                  >
                    <span className="tabular-nums leading-none">{cell.dayNumber}</span>
                    {count > 0 && (
                      <span
                        className={`mt-1 w-1.5 h-1.5 rounded-full ${
                          isStart || isEnd ? 'bg-emerald-300' : 'bg-emerald-600'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" />
                Kayıt bulunan günler
              </span>
              <span>Türkiye saati (UTC+3)</span>
            </div>
          </div>
        </section>
      )}

      {/* Main Balance Summary (Strictly scoped to Today or Selected Archive Date/Range) */}
      <section aria-label="Kasa Özeti" className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-slate-900 text-white p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-300">
            {viewMode === 'today' ? 'Bugünkü Net Kasa Bakiyesi' : 'Seçili Dönem Net Bakiye'}
          </div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold tabular-nums">
            {formatTRY(summary.netBalance)}
          </div>
          <div className="mt-2.5 text-[11px] text-slate-300 flex flex-wrap gap-x-2.5 gap-y-1 tabular-nums">
            <span>Nakit: {formatTRY(summary.nakitNet)}</span>
            <span aria-hidden="true">·</span>
            <span>POS: {formatTRY(summary.kartNet)}</span>
            <span aria-hidden="true">·</span>
            <span>Havale: {formatTRY(summary.havaleNet)}</span>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">
            {viewMode === 'today' ? 'Bugünkü Toplam Gelir' : 'Dönem Toplam Gelir'}
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
            +{formatTRY(summary.totalIncome)}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">
            {viewMode === 'today' ? 'Bugünkü Toplam Gider' : 'Dönem Toplam Gider'}
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-red-600 tabular-nums">
            -{formatTRY(summary.totalExpense)}
          </div>
        </div>
      </section>

      {/* Action Buttons & Type Filter */}
      <section className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Kasa hareket filtresi" className="flex items-center gap-1.5">
          {(['Tümü', 'Gelir', 'Gider'] as const).map((t) => {
            const active = typeFilter === t;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTypeFilter(t)}
                className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-semibold transition whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            );
          })}
        </div>

        {viewMode === 'today' ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openAddModal('Gelir')}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-800 active:scale-[0.98] transition whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Gelir Ekle
            </button>
            <button
              type="button"
              onClick={() => openAddModal('Gider')}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-white border border-red-200 text-red-700 text-xs sm:text-sm font-semibold hover:bg-red-50 active:scale-[0.98] transition whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Gider Ekle
            </button>
          </div>
        ) : (
          <span className="text-xs font-semibold text-slate-500">
            {filtered.length} arşiv kaydı gösteriliyor
          </span>
        )}
      </section>

      {/* Ledger List */}
      <section
        aria-label="Kasa Hareketleri"
        className="mt-4 rounded-2xl bg-white border border-slate-200/80 divide-y divide-slate-100 overflow-hidden"
      >
        {filtered.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">
              {viewMode === 'today'
                ? 'Bugün için kasa hareketi bulunmuyor'
                : 'Seçilen tarih için kasa kaydı bulunmuyor'}
            </p>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              {viewMode === 'today'
                ? 'Gelir veya gider ekleyerek bugünkü kasa takibinizi başlatabilir, önceki günlere ait kayıtları Geçmiş Kasa Kayıtları bölümünden inceleyebilirsiniz.'
                : 'Takvimden kayıtlı (yeşil noktalı) başka bir gün veya farklı bir tarih aralığı seçebilirsiniz.'}
            </p>
          </div>
        ) : (
          filtered.map((entry) => {
            const isIncome = entry.type === 'Gelir';
            const isDeleting = confirmDeleteId === entry.id;
            const entryDateKey = getTurkeyDateKey(entry.createdAt);
            const entryTime = formatTurkeyTime(entry.createdAt);
            const timeLabel = isMultiDayRange
              ? `${formatDateKeyShortTr(entryDateKey)} ${entryTime}`
              : entryTime;

            return (
              <div
                key={entry.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isIncome
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {isIncome ? (
                      <ArrowDownLeft className="w-5 h-5" />
                    ) : (
                      <ArrowUpRight className="w-5 h-5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {entry.description}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                      <span>{entry.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.paymentMethod}</span>
                      {timeLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{timeLabel}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <span
                    className={`text-sm sm:text-base font-extrabold tabular-nums ${
                      isIncome ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {isIncome ? '+' : '-'}
                    {formatTRY(entry.amount)}
                  </span>

                  {isDeleting ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDeleteEntry(entry.id);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
                      >
                        Sil
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[34px] px-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center">
                      {onUpdateEntry && (
                        <button
                          type="button"
                          onClick={() => openEditModal(entry)}
                          aria-label={`${entry.description} kasa kaydını düzenle`}
                          className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-sky-700 hover:bg-sky-50 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(entry.id)}
                        aria-label={`${entry.description} kasa kaydını sil`}
                        className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      <ModalSheet
        open={isFormOpen}
        title={
          editingEntry
            ? 'Kasa Hareketini Düzenle'
            : type === 'Gelir'
              ? 'Kasaya Gelir Ekle'
              : 'Kasadan Gider Ekle'
        }
        onClose={() => {
          setIsFormOpen(false);
          setEditingEntry(null);
        }}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {formError}
            </div>
          )}

          {editingEntry && (
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2 text-xs text-slate-600">
              İşlem Tarihi:{' '}
              <span className="font-semibold text-slate-900">
                {formatDateKeyShortTr(getTurkeyDateKey(editingEntry.createdAt))}{' '}
                {formatTurkeyTime(editingEntry.createdAt)}
              </span>{' '}
              (değişmeden korunur)
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {(['Gelir', 'Gider'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={`min-h-[42px] rounded-xl text-sm font-semibold border transition ${
                  type === t
                    ? t === 'Gelir'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-red-600 text-white border-red-600'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="csh-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori
              </label>
              <select
                id="csh-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as CashCategory)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {CASH_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="csh-amount"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Tutar (₺) *
              </label>
              <input
                id="csh-amount"
                type="number"
                min="1"
                step="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="csh-desc" className="block text-xs font-semibold text-slate-700 mb-1">
              Açıklama *
            </label>
            <input
              id="csh-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Örn. Ekran tamiri ödemesi veya toptancı parça alımı"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">Ödeme Yöntemi</span>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setPaymentMethod(pm)}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold border transition ${
                    paymentMethod === pm
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {pm}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => {
                setIsFormOpen(false);
                setEditingEntry(null);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold"
            >
              İptal
            </button>
            <button
              type="submit"
              className={`min-h-[44px] px-5 rounded-xl text-white text-sm font-semibold ${
                type === 'Gelir'
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              {editingEntry ? 'Güncelle' : 'Kaydet'}
            </button>
          </div>
        </form>
      </ModalSheet>
    </main>
  );
};
