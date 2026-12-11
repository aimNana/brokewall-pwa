import { CalendarRange, SlidersHorizontal, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import type { Category, ChartType, Transaction } from '../db/types'
import { getTodayIsoDate } from '../utils/format'
import type { PeriodState } from '../utils/periods'
import { AnnualAnalysisTab } from './AnnualAnalysisTab'
import { ExtraAnalysisTab } from './ExtraAnalysisTab'
import { IncomeAnalysisTab } from './IncomeAnalysisTab'

interface AnalysisViewProps {
  transactions: Transaction[]
  categoriesById: Map<string, Category>
  periodState: PeriodState
  onChangePeriod: (next: PeriodState) => void
  chartType: ChartType
  onToggleChartType: (next: ChartType) => void
  onSelectMonthOnHome: (year: number, monthIndex0: number) => void
}

export function AnalysisView({
  transactions,
  categoriesById,
  periodState,
  onChangePeriod,
  chartType,
  onToggleChartType,
  onSelectMonthOnHome,
}: AnalysisViewProps) {
  const [subTab, setSubTab] = useState<'income' | 'annual' | 'extra'>('income')
  const [annualYear, setAnnualYear] = useState(() =>
    Number(getTodayIsoDate().slice(0, 4)),
  )

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-bold text-white">Analisi</h1>
        <p className="text-xs text-slate-400">
          Entrate, riepilogo annuale e strumenti extra
        </p>
      </header>

      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-[#261a17] p-1">
        <button
          type="button"
          onClick={() => setSubTab('income')}
          className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold transition ${
            subTab === 'income'
              ? 'bg-[#f59e0b]/20 text-[#fcd34d]'
              : 'text-slate-400'
          }`}
        >
          <TrendingUp className="h-3.5 w-3.5" />
          Entrate
        </button>
        <button
          type="button"
          onClick={() => setSubTab('annual')}
          className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold transition ${
            subTab === 'annual'
              ? 'bg-[#f59e0b]/20 text-[#fcd34d]'
              : 'text-slate-400'
          }`}
        >
          <CalendarRange className="h-3.5 w-3.5" />
          Annuale
        </button>
        <button
          type="button"
          onClick={() => setSubTab('extra')}
          className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold transition ${
            subTab === 'extra'
              ? 'bg-[#f59e0b]/20 text-[#fcd34d]'
              : 'text-slate-400'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Extra
        </button>
      </div>

      {subTab === 'income' ? (
        <IncomeAnalysisTab
          transactions={transactions}
          categoriesById={categoriesById}
          periodState={periodState}
          onChangePeriod={onChangePeriod}
          chartType={chartType}
          onToggleChartType={onToggleChartType}
        />
      ) : subTab === 'annual' ? (
        <AnnualAnalysisTab
          transactions={transactions}
          categoriesById={categoriesById}
          year={annualYear}
          onChangeYear={setAnnualYear}
          onSelectMonthOnHome={onSelectMonthOnHome}
        />
      ) : (
        <ExtraAnalysisTab
          transactions={transactions}
          categoriesById={categoriesById}
          periodState={periodState}
          onChangePeriod={onChangePeriod}
        />
      )}
    </div>
  )
}
