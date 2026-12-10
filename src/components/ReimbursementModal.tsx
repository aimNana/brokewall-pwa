import { Check, Scissors, X } from 'lucide-react'
import { db } from '../db/database'
import {
  dismissReimbursementSuggestion,
  markTransactionsIgnored,
} from '../db/transactionService'
import { formatCurrencyCents, formatShortItalianDate } from '../utils/format'
import type { ReimbursementSuggestion } from '../utils/reimbursementDetector'

interface ReimbursementModalProps {
  isOpen: boolean
  suggestions: ReimbursementSuggestion[]
  onClose: () => void
}

export function ReimbursementModal({
  isOpen,
  suggestions,
  onClose,
}: ReimbursementModalProps) {
  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#151e1b] p-5 pb-7 shadow-2xl sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Scissors className="h-5 w-5 text-[#52c4a8]" />
            <div>
              <h2 className="text-base font-bold text-white">
                Possibili rimborsi di spese divise
              </h2>
              <p className="text-xs text-slate-400">
                Se hai già scalato la quota dalla spesa, ignora l&rsquo;accredito
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="rounded-full bg-white/5 p-2 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {suggestions.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#0d1311]/70 p-6 text-center text-xs text-slate-400">
            Nessun altro possibile rimborso da verificare.
          </div>
        ) : (
          <div className="space-y-3">
            {suggestions.map((s) => (
              <div
                key={s.id}
                className="space-y-2.5 rounded-2xl border border-white/10 bg-[#0d1311]/80 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-bold text-emerald-300 tabular-nums">
                    +{formatCurrencyCents(s.incomeTx.amountCents)}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {s.daysAfter === 0
                      ? 'Stesso giorno della spesa'
                      : `${s.daysAfter} giorn${s.daysAfter === 1 ? 'o' : 'i'} dopo`}
                  </span>
                </div>

                <div className="space-y-1 text-xs">
                  <div className="truncate font-semibold text-white">
                    Entrata: {s.incomeTx.customName}{' '}
                    <span className="font-normal text-slate-400">
                      ({formatShortItalianDate(s.incomeTx.date)})
                    </span>
                  </div>
                  <div className="truncate text-[#6bd9be]">
                    Spesa divisa collegabile: {s.expenseTx.customName} (rimb.
                    atteso{' '}
                    {formatCurrencyCents(s.expenseTx.reimbursedCents ?? 0)})
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void markTransactionsIgnored(db, [s.incomeTx.id])
                    }
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#45b398] py-2 text-xs font-bold text-[#071612]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Sì, è un rimborso
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void dismissReimbursementSuggestion(db, s.incomeTx.id)
                    }
                    className="rounded-xl bg-white/10 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15"
                  >
                    No, è un&rsquo;entrata
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
