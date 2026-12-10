import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Category, ChartType, Transaction } from '../db/types'
import {
  formatItalianPercent,
  summarizePeriod,
  UNCATEGORIZED_BUCKET_ID,
} from '../utils/aggregations'
import { formatCurrencyCents } from '../utils/format'
import { getPeriodRange, type PeriodState } from '../utils/periods'
import { CategoryDistributionChart } from './CategoryDistributionChart'
import { MovementsList } from './MovementsList'
import { PeriodSelector } from './PeriodSelector'

interface IncomeAnalysisTabProps {
  transactions: Transaction[]
  categoriesById: Map<string, Category>
  periodState: PeriodState
  onChangePeriod: (next: PeriodState) => void
  chartType: ChartType
  onToggleChartType: (next: ChartType) => void
}

export function IncomeAnalysisTab({
  transactions,
  categoriesById,
  periodState,
  onChangePeriod,
  chartType,
  onToggleChartType,
}: IncomeAnalysisTabProps) {
  const [selectedIncomeCatId, setSelectedIncomeCatId] = useState<string | null>(
    null,
  )

  const range = useMemo(() => getPeriodRange(periodState), [periodState])
  const summary = useMemo(
    () => summarizePeriod(transactions, categoriesById, range),
    [transactions, categoriesById, range],
  )

  useEffect(() => {
    if (
      selectedIncomeCatId &&
      !summary.incomeByCategory.some((c) => c.id === selectedIncomeCatId)
    ) {
      setSelectedIncomeCatId(null)
    }
  }, [summary.incomeByCategory, selectedIncomeCatId])

  const activeCategory = useMemo(
    () =>
      summary.incomeByCategory.find((c) => c.id === selectedIncomeCatId) ??
      null,
    [summary.incomeByCategory, selectedIncomeCatId],
  )

  const drilledIncomeMovements = useMemo(() => {
    if (!activeCategory) return []
    return summary.transactionsInPeriod.filter((tx) => {
      if (tx.type !== 'income') return false
      if (activeCategory.id === UNCATEGORIZED_BUCKET_ID) {
        return !tx.categoryId || !categoriesById.has(tx.categoryId)
      }
      return tx.categoryId === activeCategory.id
    })
  }, [summary.transactionsInPeriod, activeCategory, categoriesById])

  const allIncomeMovements = useMemo(
    () => summary.transactionsInPeriod.filter((tx) => tx.type === 'income'),
    [summary.transactionsInPeriod],
  )

  return (
    <div className="space-y-4">
      <PeriodSelector value={periodState} onChange={onChangePeriod} />

      {/* Numeri chiave */}
      <section className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-3">
          <div className="text-[11px] text-slate-400">Entrate</div>
          <div className="mt-1 text-base font-bold text-emerald-300 tabular-nums">
            {formatCurrencyCents(summary.totalIncomeCents)}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-3">
          <div className="text-[11px] text-slate-400">Uscite</div>
          <div className="mt-1 text-base font-bold text-rose-300 tabular-nums">
            {formatCurrencyCents(summary.totalExpenseCents)}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-3">
          <div className="text-[11px] text-slate-400">Saldo</div>
          <div
            className={`mt-1 text-base font-bold tabular-nums ${
              summary.balanceCents >= 0 ? 'text-white' : 'text-rose-300'
            }`}
          >
            {formatCurrencyCents(summary.balanceCents, { showPlus: true })}
          </div>
        </div>
      </section>

      {activeCategory ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#151e1b] px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setSelectedIncomeCatId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52c4a8]"
            >
              <ArrowLeft className="h-4 w-4" />
              Tutte le entrate
            </button>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: activeCategory.color }}
              />
              <span>{activeCategory.name}</span>
              <span className="text-emerald-300">
                ({formatCurrencyCents(activeCategory.amountCents)})
              </span>
            </div>
          </div>

          <MovementsList
            transactions={drilledIncomeMovements}
            categoriesById={categoriesById}
          />
        </div>
      ) : (
        <>
          <CategoryDistributionChart
            title="Entrate per categoria"
            centerLabel="Totale entrate"
            totalCents={summary.totalIncomeCents}
            items={summary.incomeByCategory.map((c) => ({
              id: c.id,
              name: c.name,
              color: c.color,
              amountCents: c.amountCents,
              percentage: c.percentage,
            }))}
            chartType={chartType}
            onToggleChartType={onToggleChartType}
            onSelectItem={(id) => setSelectedIncomeCatId(id)}
          />

          {summary.incomeByCategory.length > 0 && (
            <section className="space-y-2">
              <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Dettaglio entrate
              </h3>
              <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-[#151e1b]">
                {summary.incomeByCategory.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedIncomeCatId(cat.id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/5"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: cat.color }}
                          />
                          <span className="truncate text-sm font-semibold text-white">
                            {cat.name}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            ({cat.transactionCount})
                          </span>
                        </div>
                        <div className="shrink-0 tabular-nums">
                          <span className="text-sm font-bold text-emerald-300">
                            {formatCurrencyCents(cat.amountCents)}
                          </span>
                          <span className="ml-2 text-xs text-slate-400">
                            {formatItalianPercent(cat.percentage)}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(2, Math.min(100, cat.percentage))}%`,
                            backgroundColor: cat.color,
                          }}
                        />
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Movimenti in entrata ({allIncomeMovements.length})
            </h3>
            <MovementsList
              transactions={allIncomeMovements}
              categoriesById={categoriesById}
              emptyText={`Nessuna entrata registrata in "${range.label}".`}
            />
          </section>
        </>
      )}
    </div>
  )
}
