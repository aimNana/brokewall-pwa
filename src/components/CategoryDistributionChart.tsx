import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  LinearScale,
  Tooltip,
  type ChartOptions,
} from 'chart.js'
import { BarChart2, PieChart } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { Bar, Doughnut } from 'react-chartjs-2'
import { useVaultState } from '../db/appVault'
import type { ChartType } from '../db/types'
import { formatItalianPercent } from '../utils/aggregations'
import { formatCurrencyCents } from '../utils/format'

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Tooltip)

export interface ChartSliceItem {
  id: string
  name: string
  color: string
  amountCents: number
  percentage: number
}

interface CategoryDistributionChartProps {
  title: string
  centerLabel: string
  totalCents: number
  items: ChartSliceItem[]
  chartType: ChartType
  onToggleChartType: (next: ChartType) => void
  onSelectItem?: (id: string) => void
  footer?: ReactNode
}

export function CategoryDistributionChart({
  title,
  centerLabel,
  totalCents,
  items,
  chartType,
  onToggleChartType,
  onSelectItem,
  footer,
}: CategoryDistributionChartProps) {
  const vault = useVaultState()
  const isLight =
    (vault.settings.theme ?? 'dark') === 'light' ||
    ((vault.settings.theme ?? 'dark') === 'auto' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: light)').matches)

  const chartData = useMemo(
    () => ({
      labels: items.map((i) => i.name),
      datasets: [
        {
          data: items.map((i) => i.amountCents / 100),
          backgroundColor: items.map((i) => i.color),
          borderColor: isLight ? '#ffffff' : '#261a17',
          borderWidth: chartType === 'doughnut' ? 2 : 0,
          borderRadius: chartType === 'horizontalBar' ? 6 : 0,
        },
      ],
    }),
    [items, chartType, isLight],
  )

  const doughnutOptions = useMemo<ChartOptions<'doughnut'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      cutout: '68%',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1b1210',
          borderColor: 'rgba(255,255,255,0.12)',
          borderWidth: 1,
          titleColor: '#f8fafc',
          bodyColor: '#cbd5e1',
          callbacks: {
            label: (ctx) => {
              const item = items[ctx.dataIndex]
              if (!item) return ''
              return ` ${formatCurrencyCents(item.amountCents)} (${formatItalianPercent(item.percentage)})`
            },
          },
        },
      },
      onClick: (_event, elements) => {
        if (!onSelectItem || elements.length === 0) return
        const idx = elements[0].index
        const target = items[idx]
        if (target) onSelectItem(target.id)
      },
    }),
    [items, onSelectItem],
  )

  const barOptions = useMemo<ChartOptions<'bar'>>(
    () => ({
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1b1210',
          borderColor: 'rgba(255,255,255,0.12)',
          borderWidth: 1,
          callbacks: {
            label: (ctx) => {
              const item = items[ctx.dataIndex]
              if (!item) return ''
              return ` ${formatCurrencyCents(item.amountCents)} (${formatItalianPercent(item.percentage)})`
            },
          },
        },
      },
      scales: {
        x: {
          grid: {
            color: isLight
              ? 'rgba(41,31,27,0.08)'
              : 'rgba(255,255,255,0.06)',
          },
          ticks: {
            color: isLight ? '#78716c' : '#a8a29e',
            font: { size: 10 },
            callback: (val) => `${val} €`,
          },
        },
        y: {
          grid: { display: false },
          ticks: {
            color: isLight ? '#1c1917' : '#f5f5f4',
            font: { size: 11 },
          },
        },
      },
      onClick: (_event, elements) => {
        if (!onSelectItem || elements.length === 0) return
        const idx = elements[0].index
        const target = items[idx]
        if (target) onSelectItem(target.id)
      },
    }),
    [items, onSelectItem, isLight],
  )

  return (
    <div className="rounded-2xl border border-white/10 bg-[#261a17] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        <div className="inline-flex rounded-xl bg-[#1b1210] p-0.5">
          <button
            type="button"
            onClick={() => onToggleChartType('doughnut')}
            aria-label="Grafico a ciambella"
            title="Grafico a ciambella"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
              chartType === 'doughnut'
                ? 'bg-[#f59e0b]/25 text-[#fcd34d]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <PieChart className="h-3.5 w-3.5" />
            <span>Ciambella</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleChartType('horizontalBar')}
            aria-label="Grafico a barre"
            title="Grafico a barre"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
              chartType === 'horizontalBar'
                ? 'bg-[#f59e0b]/25 text-[#fcd34d]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5" />
            <span>Barre</span>
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">
          Nessuna spesa registrata in questo periodo.
        </div>
      ) : chartType === 'doughnut' ? (
        <div className="relative mx-auto h-52 w-52">
          <Doughnut data={chartData} options={doughnutOptions} />
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="max-w-[115px] truncate text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              {centerLabel}
            </span>
            <span className="mt-0.5 text-lg font-extrabold text-white tabular-nums">
              {formatCurrencyCents(totalCents)}
            </span>
          </div>
        </div>
      ) : (
        <div
          style={{ height: Math.max(150, items.length * 36 + 32) }}
          className="w-full"
        >
          <Bar data={chartData} options={barOptions} />
        </div>
      )}

      {footer && (
        <div className="mt-4 border-t border-white/10 pt-2">{footer}</div>
      )}
    </div>
  )
}
