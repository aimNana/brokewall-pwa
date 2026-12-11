import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { getTodayIsoDate } from '../utils/format'
import {
  getPeriodRange,
  shiftPeriod,
  type PeriodMode,
  type PeriodState,
} from '../utils/periods'

interface PeriodSelectorProps {
  value: PeriodState
  onChange: (next: PeriodState) => void
}

const MODE_LABELS: { mode: PeriodMode; label: string }[] = [
  { mode: 'week', label: 'Settimana' },
  { mode: 'month', label: 'Mese' },
  { mode: 'year', label: 'Anno' },
  { mode: 'custom', label: 'Date' },
]

export function PeriodSelector({ value, onChange }: PeriodSelectorProps) {
  const range = getPeriodRange(value)
  const today = getTodayIsoDate()
  const isNotCurrent =
    value.mode !== 'custom' &&
    (today < range.start || today > range.end)

  const handleModeChange = (mode: PeriodMode) => {
    if (mode === value.mode) return
    onChange({
      ...value,
      mode,
    })
  }

  return (
    <div className="space-y-2 rounded-2xl border border-white/10 bg-[#261a17] p-2.5">
      {/* Switch modalità */}
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#1b1210] p-1">
        {MODE_LABELS.map((item) => (
          <button
            key={item.mode}
            type="button"
            onClick={() => handleModeChange(item.mode)}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              value.mode === item.mode
                ? 'bg-[#f59e0b]/25 text-[#fcd34d] ring-1 ring-[#f59e0b]/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Navigazione avanti / indietro + periodo in chiaro */}
      <div className="flex items-center justify-between gap-2 px-1">
        <button
          type="button"
          onClick={() => onChange(shiftPeriod(value, -1))}
          aria-label="Periodo precedente"
          className="rounded-xl bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 active:scale-95"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="min-w-0 text-center">
          <div className="truncate text-sm font-semibold text-white">
            {range.label}
          </div>
          {isNotCurrent && (
            <button
              type="button"
              onClick={() => onChange({ ...value, anchorDate: today })}
              className="mt-0.5 text-[11px] font-medium text-[#fbbf24] hover:underline"
            >
              Torna a oggi
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onChange(shiftPeriod(value, 1))}
          aria-label="Periodo successivo"
          className="rounded-xl bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 active:scale-95"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Intervallo personalizzato */}
      {value.mode === 'custom' && (
        <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-2">
          <div>
            <label className="mb-1 flex items-center gap-1 text-[11px] text-slate-400">
              <Calendar className="h-3 w-3" />
              Dal
            </label>
            <input
              type="date"
              value={value.customStart}
              onChange={(e) =>
                onChange({ ...value, customStart: e.target.value })
              }
              className="w-full rounded-xl border border-white/10 bg-[#1b1210] px-2.5 py-1.5 text-xs text-white focus:border-[#f59e0b] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 flex items-center gap-1 text-[11px] text-slate-400">
              <Calendar className="h-3 w-3" />
              Al
            </label>
            <input
              type="date"
              value={value.customEnd}
              onChange={(e) =>
                onChange({ ...value, customEnd: e.target.value })
              }
              className="w-full rounded-xl border border-white/10 bg-[#1b1210] px-2.5 py-1.5 text-xs text-white focus:border-[#f59e0b] focus:outline-none"
            />
          </div>
        </div>
      )}
    </div>
  )
}
