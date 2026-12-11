import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
  type ChartOptions,
} from 'chart.js'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Bar } from 'react-chartjs-2'
import type { Category, Transaction } from '../db/types'
import { formatItalianPercent } from '../utils/aggregations'
import { summarizeAnnual } from '../utils/annualAggregation'
import { formatCurrencyCents, getTodayIsoDate } from '../utils/format'

ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip, Legend)

interface AnnualAnalysisTabProps {
  transactions: Transaction[]
  categoriesById: Map<string, Category>
  year: number
  onChangeYear: (nextYear: number) => void
  onSelectMonthOnHome?: (year: number, monthIndex0: number) => void
}

export function AnnualAnalysisTab({
  transactions,
  categoriesById,
  year,
  onChangeYear,
  onSelectMonthOnHome,
}: AnnualAnalysisTabProps) {
  const [expandedCatId, setExpandedCatId] = useState<string | null>(null)
  const todayIso = getTodayIsoDate()

  const annual = useMemo(
    () => summarizeAnnual(transactions, categoriesById, year, todayIso),
    [transactions, categoriesById, year, todayIso],
  )

  const chartData = useMemo(
    () => ({
      labels: annual.months.map((m) => m.shortName),
      datasets: [
        {
          label: 'Entrate',
          data: annual.months.map((m) => m.incomeCents / 100),
          backgroundColor: 'rgba(52, 211, 153, 0.78)',
          borderRadius: 4,
        },
        {
          label: 'Uscite',
          data: annual.months.map((m) => m.expenseCents / 100),
          backgroundColor: 'rgba(251, 113, 133, 0.82)',
          borderRadius: 4,
        },
      ],
    }),
    [annual.months],
  )

  const chartOptions = useMemo<ChartOptions<'bar'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: { color: '#cbd5e1', boxWidth: 10, font: { size: 11 } },
        },
        tooltip: {
          backgroundColor: '#1b1210',
          borderColor: 'rgba(255,255,255,0.12)',
          borderWidth: 1,
          callbacks: {
            label: (ctx) => {
              const val = Number(ctx.raw ?? 0)
              return ` ${ctx.dataset.label}: ${formatCurrencyCents(Math.round(val * 100))}`
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#94a3b8', font: { size: 10 } },
        },
        y: {
          grid: { color: 'rgba(255,255,255,0.06)' },
          ticks: {
            color: '#94a3b8',
            font: { size: 10 },
            callback: (val) => `${val} €`,
          },
        },
      },
    }),
    [],
  )

  return (
    <div className="space-y-4">
      {/* Selettore anno */}
      <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#261a17] px-3 py-2.5">
        <button
          type="button"
          onClick={() => onChangeYear(year - 1)}
          aria-label="Anno precedente"
          className="rounded-xl bg-white/5 p-2 text-slate-300 hover:bg-white/10"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="text-center">
          <div className="text-base font-bold text-white">Anno {year}</div>
          <div className="text-[11px] text-slate-400">
            Medie calcolate su {annual.elapsedMonths} mes
            {annual.elapsedMonths === 1 ? 'e' : 'i'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onChangeYear(year + 1)}
          aria-label="Anno successivo"
          className="rounded-xl bg-white/5 p-2 text-slate-300 hover:bg-white/10"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* KPI annuali */}
      <section className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-white/10 bg-[#261a17] p-3">
          <div className="text-[11px] text-slate-400">Uscite anno</div>
          <div className="mt-1 text-base font-bold text-rose-300 tabular-nums">
            {formatCurrencyCents(annual.totalExpenseCents)}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#261a17] p-3">
          <div className="text-[11px] text-slate-400">Entrate anno</div>
          <div className="mt-1 text-base font-bold text-emerald-300 tabular-nums">
            {formatCurrencyCents(annual.totalIncomeCents)}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#261a17] p-3">
          <div className="text-[11px] text-slate-400">Saldo anno</div>
          <div
            className={`mt-1 text-base font-bold tabular-nums ${
              annual.balanceCents >= 0 ? 'text-white' : 'text-rose-300'
            }`}
          >
            {formatCurrencyCents(annual.balanceCents, { showPlus: true })}
          </div>
        </div>
      </section>

      {/* Grafico barre mese per mese */}
      <section className="rounded-2xl border border-white/10 bg-[#261a17] p-4">
        <h2 className="mb-3 text-sm font-semibold text-white">
          Andamento mese per mese ({year})
        </h2>
        <div className="h-56 w-full">
          <Bar data={chartData} options={chartOptions} />
        </div>
      </section>

      {/* Spesa per categoria su tutto l'anno + media mensile */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Uscite annuali per categoria
          </h3>
          <span className="text-[11px] text-slate-500">Totale · Media/mese</span>
        </div>

        {annual.expenseByCategory.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 bg-[#261a17]/50 p-5 text-center text-xs text-slate-400">
            Nessuna spesa registrata nel {year}.
          </div>
        ) : (
          <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-[#261a17]">
            {annual.expenseByCategory.map((cat) => {
              const isExpanded = expandedCatId === cat.id
              return (
                <div key={cat.id}>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCatId(isExpanded ? null : cat.id)
                    }
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span className="truncate text-sm font-semibold text-white">
                          {cat.name}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {formatItalianPercent(cat.percentage)}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 text-right tabular-nums">
                      <div>
                        <div className="text-sm font-bold text-white">
                          {formatCurrencyCents(cat.amountCents)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatCurrencyCents(cat.monthlyAvgCents)}/mese
                        </div>
                      </div>
                      <ChevronDown
                        className={`h-4 w-4 text-slate-500 transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {isExpanded && cat.subcategories.length > 0 && (
                    <div className="divide-y divide-white/5 border-t border-white/5 bg-[#1b1210]/50">
                      {cat.subcategories.map((sub) => (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between py-2 pl-9 pr-4 text-xs"
                        >
                          <span className="text-slate-300">
                            {sub.name}{' '}
                            <span className="text-slate-500">
                              ({formatItalianPercent(sub.percentageOfMacro)})
                            </span>
                          </span>
                          <div className="text-right tabular-nums">
                            <span className="font-semibold text-slate-200">
                              {formatCurrencyCents(sub.amountCents)}
                            </span>
                            <span className="ml-2 text-slate-500">
                              ({formatCurrencyCents(sub.monthlyAvgCents)}/m)
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Tabella mese per mese */}
      <section className="space-y-2">
        <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Dettaglio mese per mese
        </h3>
        <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-[#261a17]">
          {annual.months.map((m) => {
            const hasActivity = m.expenseCents > 0 || m.incomeCents > 0
            return (
              <button
                key={m.monthIndex}
                type="button"
                disabled={!onSelectMonthOnHome}
                onClick={() => onSelectMonthOnHome?.(year, m.monthIndex)}
                className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs transition hover:bg-white/5 ${
                  hasActivity ? '' : 'opacity-45'
                }`}
              >
                <span className="w-20 font-semibold text-white">
                  {m.longName}
                </span>
                <div className="flex flex-1 items-center justify-end gap-3 tabular-nums">
                  <span className="text-rose-300">
                    -{formatCurrencyCents(m.expenseCents)}
                  </span>
                  <span className="text-emerald-300">
                    +{formatCurrencyCents(m.incomeCents)}
                  </span>
                  <span
                    className={`min-w-[76px] text-right font-bold ${
                      m.balanceCents >= 0 ? 'text-white' : 'text-rose-300'
                    }`}
                  >
                    {formatCurrencyCents(m.balanceCents, { showPlus: true })}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}
