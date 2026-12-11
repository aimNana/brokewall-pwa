import {
  ArrowDownRight,
  ArrowUpRight,
  Gauge,
  Plus,
  Repeat,
  Scale,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { updateCategoryBudget } from '../db/categoryService'
import { db } from '../db/database'
import { updateTransactionRecurring } from '../db/transactionService'
import type { Category, RecurringPeriod, Transaction } from '../db/types'
import { formatItalianPercent } from '../utils/aggregations'
import {
  compareWithPreviousPeriod,
  computeMonthlyBudgets,
  computeRecurringSummary,
} from '../utils/extraAnalytics'
import {
  formatCurrencyCents,
  formatShortItalianDate,
  getTodayIsoDate,
  parseItalianAmountToCents,
} from '../utils/format'
import { getPeriodRange, type PeriodState } from '../utils/periods'
import { PeriodSelector } from './PeriodSelector'

interface ExtraAnalysisTabProps {
  transactions: Transaction[]
  categoriesById: Map<string, Category>
  periodState: PeriodState
  onChangePeriod: (next: PeriodState) => void
}

const PERIOD_LABELS: Record<RecurringPeriod, string> = {
  monthly: 'Mensile',
  yearly: 'Annuale',
  weekly: 'Settimanale',
}

export function ExtraAnalysisTab({
  transactions,
  categoriesById,
  periodState,
  onChangePeriod,
}: ExtraAnalysisTabProps) {
  const [showBudgetForm, setShowBudgetForm] = useState(false)
  const [budgetCatId, setBudgetCatId] = useState('')
  const [budgetAmountInput, setBudgetAmountInput] = useState('')
  const [budgetError, setBudgetError] = useState<string | null>(null)

  const [showRecurringPicker, setShowRecurringPicker] = useState(false)
  const [selectedRecurringPeriod, setSelectedRecurringPeriod] =
    useState<RecurringPeriod>('monthly')

  const range = useMemo(() => getPeriodRange(periodState), [periodState])

  const expenseMacros = useMemo(
    () =>
      [...categoriesById.values()]
        .filter((c) => c.kind === 'expense' && c.parentId === null)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categoriesById],
  )

  // Mese usato per i budget (mese dell'anchorDate o mese corrente)
  const budgetYearMonth = useMemo(() => {
    if (periodState.mode === 'month') {
      return periodState.anchorDate.slice(0, 7)
    }
    return getTodayIsoDate().slice(0, 7)
  }, [periodState])

  const budgets = useMemo(
    () => computeMonthlyBudgets(transactions, expenseMacros, budgetYearMonth),
    [transactions, expenseMacros, budgetYearMonth],
  )

  const recurring = useMemo(
    () => computeRecurringSummary(transactions, categoriesById, range),
    [transactions, categoriesById, range],
  )

  const comparison = useMemo(
    () => compareWithPreviousPeriod(transactions, categoriesById, periodState),
    [transactions, categoriesById, periodState],
  )

  const nonRecurringCandidates = useMemo(
    () =>
      transactions
        .filter(
          (t) =>
            t.type === 'expense' &&
            t.status !== 'ignored' &&
            !t.isRecurring,
        )
        .slice(0, 20),
    [transactions],
  )

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault()
    setBudgetError(null)
    const targetId = budgetCatId || expenseMacros[0]?.id
    if (!targetId) return

    const cents = parseItalianAmountToCents(budgetAmountInput)
    if (cents === null) {
      setBudgetError('Inserisci un importo budget valido (es. 300)')
      return
    }

    await updateCategoryBudget(db, targetId, cents)
    setBudgetAmountInput('')
    setShowBudgetForm(false)
  }

  return (
    <div className="space-y-4 pb-8">
      <PeriodSelector value={periodState} onChange={onChangePeriod} />

      {/* 1. CONFRONTO CON IL PERIODO PRECEDENTE */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#261a17] p-4">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-[#fbbf24]" />
          <div>
            <h2 className="text-sm font-bold text-white">
              Confronto con periodo precedente
            </h2>
            <p className="text-[11px] text-slate-400">
              {comparison.currentRange.label} vs{' '}
              {comparison.previousRange.label}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-[#1b1210] p-3">
            <div className="text-[11px] text-slate-400">Uscite</div>
            <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
              {formatCurrencyCents(comparison.currentExpenseCents)}
            </div>
            <div
              className={`mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
                comparison.expenseDeltaCents > 0
                  ? 'text-rose-300'
                  : comparison.expenseDeltaCents < 0
                    ? 'text-emerald-300'
                    : 'text-slate-400'
              }`}
            >
              {comparison.expenseDeltaCents > 0 ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : comparison.expenseDeltaCents < 0 ? (
                <ArrowDownRight className="h-3.5 w-3.5" />
              ) : null}
              {formatCurrencyCents(comparison.expenseDeltaCents, {
                showPlus: true,
              })}
            </div>
          </div>

          <div className="rounded-xl bg-[#1b1210] p-3">
            <div className="text-[11px] text-slate-400">Entrate</div>
            <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
              {formatCurrencyCents(comparison.currentIncomeCents)}
            </div>
            <div
              className={`mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
                comparison.incomeDeltaCents >= 0
                  ? 'text-emerald-300'
                  : 'text-rose-300'
              }`}
            >
              {formatCurrencyCents(comparison.incomeDeltaCents, {
                showPlus: true,
              })}
            </div>
          </div>
        </div>

        {comparison.categoryDeltas.length > 0 ? (
          <div className="divide-y divide-white/5 rounded-xl border border-white/5 bg-[#1b1210]/70">
            {comparison.categoryDeltas.slice(0, 6).map((d) => {
              const up = d.deltaCents > 0
              return (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: d.color }}
                    />
                    <span className="truncate font-medium text-slate-200">
                      {d.name}
                    </span>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <span
                      className={`font-bold ${
                        up ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      {formatCurrencyCents(d.deltaCents, { showPlus: true })}
                    </span>
                    {d.deltaPercent !== null && (
                      <span className="ml-1.5 text-[11px] text-slate-400">
                        ({d.deltaPercent > 0 ? '+' : ''}
                        {formatItalianPercent(d.deltaPercent)})
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Nessuna differenza tra i due periodi.
          </p>
        )}
      </section>

      {/* 2. SPESE RICORRENTI (FISSE VS VARIABILI) */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#261a17] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Repeat className="h-4 w-4 text-[#fbbf24]" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Spese ricorrenti (Fisse vs Variabili)
              </h2>
              <p className="text-[11px] text-slate-400">
                Abbonamenti, affitto o bollette fisse
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRecurringPicker((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-[#fcd34d] hover:bg-white/10"
          >
            <Plus className="h-3.5 w-3.5" />
            Segna spesa
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-[#1b1210] p-3">
            <div className="text-[11px] text-slate-400">
              Fisse nel periodo
            </div>
            <div className="mt-0.5 text-sm font-bold text-violet-300 tabular-nums">
              {formatCurrencyCents(recurring.periodFixedCents)}
            </div>
          </div>
          <div className="rounded-xl bg-[#1b1210] p-3">
            <div className="text-[11px] text-slate-400">
              Variabili nel periodo
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-200 tabular-nums">
              {formatCurrencyCents(recurring.periodVariableCents)}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-violet-500/20 bg-violet-500/10 px-3 py-2.5 text-xs">
          <span className="text-violet-200">Costo stimato ricorrenti:</span>
          <div className="text-right font-bold text-white tabular-nums">
            <span>
              {formatCurrencyCents(recurring.totalMonthlyRecurringCents)}/mese
            </span>
            <span className="ml-2 text-violet-300">
              ({formatCurrencyCents(recurring.totalYearlyRecurringCents)}/anno)
            </span>
          </div>
        </div>

        {showRecurringPicker && (
          <div className="space-y-2 rounded-xl border border-[#f59e0b]/30 bg-[#1b1210] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">
                Scegli frequenza e tocca un movimento:
              </span>
              <select
                value={selectedRecurringPeriod}
                onChange={(e) =>
                  setSelectedRecurringPeriod(e.target.value as RecurringPeriod)
                }
                className="rounded-lg border border-white/10 bg-[#261a17] px-2 py-1 text-xs text-white"
              >
                <option value="monthly">Mensile</option>
                <option value="yearly">Annuale</option>
                <option value="weekly">Settimanale</option>
              </select>
            </div>
            {nonRecurringCandidates.length === 0 ? (
              <p className="text-xs text-slate-400">
                Nessun altro movimento di spesa disponibile.
              </p>
            ) : (
              <div className="max-h-44 space-y-1 overflow-y-auto">
                {nonRecurringCandidates.map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() =>
                      void updateTransactionRecurring(
                        db,
                        tx.id,
                        true,
                        selectedRecurringPeriod,
                      )
                    }
                    className="flex w-full items-center justify-between rounded-lg bg-white/5 px-2.5 py-1.5 text-left text-xs hover:bg-white/10"
                  >
                    <span className="truncate text-slate-200">
                      {tx.customName}{' '}
                      <span className="text-slate-500">
                        ({formatShortItalianDate(tx.date)})
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold text-rose-300 tabular-nums">
                      {formatCurrencyCents(tx.amountCents)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {recurring.items.length > 0 && (
          <div className="divide-y divide-white/5 rounded-xl border border-white/5 bg-[#1b1210]/70">
            {recurring.items.map((item) => (
              <div
                key={item.tx.id}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: item.categoryColor }}
                    />
                    <span className="truncate font-semibold text-white">
                      {item.tx.customName}
                    </span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
                      {PERIOD_LABELS[item.period]}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {item.categoryName} ·{' '}
                    {formatCurrencyCents(item.yearlyCostCents)}/anno
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-bold text-white tabular-nums">
                    {formatCurrencyCents(item.monthlyCostCents)}/m
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void updateTransactionRecurring(db, item.tx.id, false, null)
                    }
                    title="Rimuovi da ricorrenti"
                    className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. BUDGET MENSILE OPZIONALE PER CATEGORIA */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#261a17] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-[#fbbf24]" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Budget mensile ({budgetYearMonth})
              </h2>
              <p className="text-[11px] text-slate-400">
                Opzionale: monitora una soglia di spesa per categoria
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setBudgetCatId(expenseMacros[0]?.id ?? '')
              setBudgetError(null)
              setShowBudgetForm((v) => !v)
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-[#fcd34d] hover:bg-white/10"
          >
            <Plus className="h-3.5 w-3.5" />
            Imposta budget
          </button>
        </div>

        {showBudgetForm && (
          <form
            onSubmit={(e) => void handleSaveBudget(e)}
            className="space-y-2 rounded-xl border border-[#f59e0b]/30 bg-[#1b1210] p-3"
          >
            {budgetError && (
              <div className="text-xs text-rose-300">{budgetError}</div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={budgetCatId || expenseMacros[0]?.id || ''}
                onChange={(e) => setBudgetCatId(e.target.value)}
                className="rounded-xl border border-white/10 bg-[#261a17] px-3 py-2 text-xs text-white"
              >
                {expenseMacros.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode="decimal"
                value={budgetAmountInput}
                onChange={(e) => setBudgetAmountInput(e.target.value)}
                placeholder="Importo mensile € (es. 250)"
                className="rounded-xl border border-white/10 bg-[#261a17] px-3 py-2 text-xs text-white focus:border-[#f59e0b] focus:outline-none"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[#f59e0b] py-2 text-xs font-bold text-[#1b1210]"
              >
                Salva budget
              </button>
              <button
                type="button"
                onClick={() => setShowBudgetForm(false)}
                className="rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-300"
              >
                Annulla
              </button>
            </div>
          </form>
        )}

        {budgets.length > 0 && (
          <div className="space-y-2.5">
            {budgets.map((b) => {
              const barColor = b.isOverBudget
                ? '#F43F5E'
                : b.percentUsed >= 80
                  ? '#F59E0B'
                  : b.color

              return (
                <div
                  key={b.categoryId}
                  className="space-y-1.5 rounded-xl bg-[#1b1210]/70 p-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: b.color }}
                      />
                      <span className="font-semibold text-white">
                        {b.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span>
                        <strong
                          className={
                            b.isOverBudget ? 'text-rose-300' : 'text-white'
                          }
                        >
                          {formatCurrencyCents(b.spentCents)}
                        </strong>
                        <span className="text-slate-400">
                          {' '}
                          / {formatCurrencyCents(b.budgetCents)}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void updateCategoryBudget(db, b.categoryId, null)
                        }
                        title="Rimuovi budget"
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, b.percentUsed)}%`,
                        backgroundColor: barColor,
                      }}
                    />
                  </div>

                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>{formatItalianPercent(b.percentUsed)} usato</span>
                    <span>
                      {b.isOverBudget
                        ? `Superato di ${formatCurrencyCents(Math.abs(b.remainingCents))}`
                        : `Restano ${formatCurrencyCents(b.remainingCents)}`}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
