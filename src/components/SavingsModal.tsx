import { PiggyBank, Plus, Minus, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { db } from '../db/database'
import {
  addSavingsMovement,
  computeSavingsBalanceCents,
  deleteSavingsEntry,
  setSavingsTargetBalance,
} from '../db/savingsService'
import type { SavingsEntry } from '../db/types'
import {
  formatCurrencyCents,
  formatShortItalianDate,
  getTodayIsoDate,
  parseItalianAmountToCents,
} from '../utils/format'

interface SavingsModalProps {
  isOpen: boolean
  entries: SavingsEntry[]
  onClose: () => void
}

export function SavingsModal({ isOpen, entries, onClose }: SavingsModalProps) {
  const [mode, setMode] = useState<'deposit' | 'withdrawal' | 'set'>('deposit')
  const [amountInput, setAmountInput] = useState('')
  const [noteInput, setNoteInput] = useState('')
  const [dateInput, setDateInput] = useState(() => getTodayIsoDate())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const balanceCents = useMemo(
    () => computeSavingsBalanceCents(entries),
    [entries],
  )

  const sortedEntries = useMemo(
    () =>
      [...entries].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
      ),
    [entries],
  )

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const trimmed = amountInput.trim()

    let cents: number | null = null
    if (mode === 'set' && /^0([.,]0{1,2})?$/.test(trimmed)) {
      cents = 0
    } else {
      cents = parseItalianAmountToCents(trimmed)
    }

    if (cents === null) {
      setError('Inserisci un importo valido (es. 500 o 1.250,00)')
      return
    }

    setSaving(true)
    try {
      if (mode === 'set') {
        await setSavingsTargetBalance(db, {
          targetBalanceCents: cents,
          date: dateInput || getTodayIsoDate(),
          note: noteInput,
        })
      } else {
        await addSavingsMovement(db, {
          kind: mode,
          amountCents: cents,
          date: dateInput || getTodayIsoDate(),
          note: noteInput,
        })
      }
      setAmountInput('')
      setNoteInput('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore salvataggio')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#151e1b] p-5 pb-7 shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#45b398]/20 text-[#6bd9be]">
              <PiggyBank className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Conto Risparmi</h2>
              <p className="text-[11px] text-slate-400">
                Separato da spese ed entrate mensili
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="rounded-full bg-white/5 p-2 text-slate-300 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Saldo attuale */}
        <div className="mb-4 rounded-2xl border border-[#45b398]/30 bg-[#0d1311] p-4 text-center">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Totale risparmi
          </div>
          <div
            className={`mt-1 text-3xl font-extrabold tabular-nums ${
              balanceCents >= 0 ? 'text-[#6bd9be]' : 'text-rose-300'
            }`}
          >
            {formatCurrencyCents(balanceCents)}
          </div>
        </div>

        {/* Selettore azione */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0d1311] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('deposit')
                setError(null)
              }}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'deposit'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              Versa
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('withdrawal')
                setError(null)
              }}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'withdrawal'
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'text-slate-400'
              }`}
            >
              <Minus className="h-3.5 w-3.5" />
              Preleva
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('set')
                setError(null)
              }}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'set'
                  ? 'bg-[#45b398]/25 text-[#7de4ca]'
                  : 'text-slate-400'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Imposta saldo
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                {mode === 'set' ? 'Nuovo saldo (€)' : 'Importo (€)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder={mode === 'set' ? 'Es. 5.200,00' : 'Es. 250,00'}
                className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2.5 text-sm font-semibold text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Data
              </label>
              <input
                type="date"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2.5 text-sm text-white focus:border-[#45b398] focus:outline-none"
              />
            </div>
          </div>

          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder={
              mode === 'deposit'
                ? 'Nota opzionale (es. Accantonamento mensile)...'
                : mode === 'withdrawal'
                  ? 'Nota opzionale (es. Emergenza / Viaggio)...'
                  : 'Nota opzionale (es. Saldo reale conto)...'
            }
            className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
          />

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-2xl bg-[#45b398] py-3 text-sm font-bold text-[#071612] hover:bg-[#52c4a8] disabled:opacity-50"
          >
            {saving
              ? 'Salvataggio...'
              : mode === 'deposit'
                ? 'Aggiungi ai risparmi'
                : mode === 'withdrawal'
                  ? 'Registra prelievo'
                  : 'Aggiorna saldo risparmi'}
          </button>
        </form>

        {/* Storico variazioni */}
        <div className="mt-5 space-y-2">
          <div className="text-xs font-semibold text-slate-300">
            Storico movimenti risparmi ({sortedEntries.length})
          </div>
          {sortedEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#0d1311]/50 p-4 text-center text-xs text-slate-400">
              Nessuna voce ancora: imposta il tuo saldo attuale o aggiungi il primo
              versamento.
            </div>
          ) : (
            <div className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-[#0d1311]/70">
              {sortedEntries.map((entry) => {
                const isPositive = entry.deltaCents >= 0
                return (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-white">
                        {entry.note}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatShortItalianDate(entry.date)}
                        {entry.kind === 'adjustment' ? ' · Rettifica saldo' : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`font-bold tabular-nums ${
                          isPositive ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {formatCurrencyCents(Math.abs(entry.deltaCents), {
                          signedExpense: !isPositive,
                          showPlus: isPositive,
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() => void deleteSavingsEntry(db, entry.id)}
                        aria-label="Elimina voce risparmi"
                        className="rounded-lg p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
