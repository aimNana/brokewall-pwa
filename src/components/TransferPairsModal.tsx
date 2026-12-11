import { ArrowLeftRight, Check, X } from 'lucide-react'
import { db } from '../db/database'
import {
  dismissTransferPair,
  markTransactionsIgnored,
} from '../db/transactionService'
import { formatCurrencyCents, formatShortItalianDate } from '../utils/format'
import type { TransferPair } from '../utils/transferDetector'

interface TransferPairsModalProps {
  isOpen: boolean
  pairs: TransferPair[]
  onClose: () => void
}

export function TransferPairsModal({
  isOpen,
  pairs,
  onClose,
}: TransferPairsModalProps) {
  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#261a17] p-5 pb-7 shadow-2xl sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-5 w-5 text-sky-300" />
            <div>
              <h2 className="text-base font-bold text-white">
                Possibili trasferimenti tra conti
              </h2>
              <p className="text-xs text-slate-400">
                Uscita ed entrata di uguale importo entro 3 giorni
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

        {pairs.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#1b1210]/70 p-6 text-center text-xs text-slate-400">
            Nessun altro trasferimento sospetto trovato.
          </div>
        ) : (
          <div className="space-y-3">
            {pairs.map((pair) => (
              <div
                key={pair.id}
                className="space-y-2.5 rounded-2xl border border-white/10 bg-[#1b1210]/80 p-3.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-base font-bold text-white tabular-nums">
                    {formatCurrencyCents(pair.amountCents)}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {pair.daysApart === 0
                      ? 'Stesso giorno'
                      : `A ${pair.daysApart} giorn${pair.daysApart === 1 ? 'o' : 'i'} di distanza`}
                  </span>
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2 text-rose-300">
                    <span className="truncate">
                      ↗ Uscita: {pair.expenseTx.customName}
                    </span>
                    <span className="shrink-0 text-slate-400">
                      {formatShortItalianDate(pair.expenseTx.date)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-emerald-300">
                    <span className="truncate">
                      ↙ Entrata: {pair.incomeTx.customName}
                    </span>
                    <span className="shrink-0 text-slate-400">
                      {formatShortItalianDate(pair.incomeTx.date)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void markTransactionsIgnored(db, [
                        pair.expenseTx.id,
                        pair.incomeTx.id,
                      ])
                    }
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#f59e0b] py-2 text-xs font-bold text-[#1b1210]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    È un trasferimento
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void dismissTransferPair(db, [
                        pair.expenseTx.id,
                        pair.incomeTx.id,
                      ])
                    }
                    className="rounded-xl bg-white/10 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15"
                  >
                    No, contali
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
