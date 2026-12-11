import { Trash2 } from 'lucide-react'
import { db } from '../db/database'
import { deleteTransaction } from '../db/transactionService'
import type { Category, Transaction } from '../db/types'
import {
  formatSplitSummaryText,
  getEffectiveAmountCents,
} from '../utils/aggregations'
import { formatCurrencyCents, formatShortItalianDate } from '../utils/format'

interface MovementsListProps {
  transactions: Transaction[]
  categoriesById: Map<string, Category>
  emptyText?: string
  allowDelete?: boolean
}

export function MovementsList({
  transactions,
  categoriesById,
  emptyText = 'Nessun movimento ancora. Tocca + in basso per aggiungerne uno.',
  allowDelete = true,
}: MovementsListProps) {
  if (transactions.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-[#261a17]/50 p-6 text-center text-sm text-slate-400">
        {emptyText}
      </div>
    )
  }

  return (
    <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-[#261a17]">
      {transactions.map((tx) => {
        const macro = tx.categoryId ? categoriesById.get(tx.categoryId) : null
        const sub = tx.subcategoryId ? categoriesById.get(tx.subcategoryId) : null
        const isExpense = tx.type === 'expense'
        const effectiveCents = getEffectiveAmountCents(tx)
        const isSplitOrReimbursed =
          Boolean(tx.reimbursedCents) ||
          Boolean(tx.splits && tx.splits.length > 0)
        const splitSummary = formatSplitSummaryText(
          tx,
          categoriesById,
          formatCurrencyCents,
        )

        return (
          <div
            key={tx.id}
            className="flex items-center justify-between gap-3 px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{
                  backgroundColor: macro?.color ?? '#F59E0B',
                }}
              />
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-white">
                  {tx.customName}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                  <span>{formatShortItalianDate(tx.date)}</span>
                  <span>·</span>
                  {macro ? (
                    <span className="text-slate-300">
                      {macro.name}
                      {sub ? ` / ${sub.name}` : ''}
                    </span>
                  ) : (
                    <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                      Da categorizzare
                    </span>
                  )}
                  {isSplitOrReimbursed && (
                    <span className="rounded-md bg-[#f59e0b]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#fcd34d]">
                      Divisa
                    </span>
                  )}
                </div>
                {splitSummary && (
                  <div className="mt-0.5 truncate text-[11px] text-[#fbbf24]">
                    {splitSummary}
                  </div>
                )}
                {tx.note && (
                  <div className="mt-0.5 truncate text-[11px] text-slate-500">
                    {tx.note}
                  </div>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="text-right tabular-nums">
                <span
                  className={`text-sm font-semibold ${
                    isExpense ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {formatCurrencyCents(effectiveCents, {
                    signedExpense: isExpense,
                    showPlus: !isExpense,
                  })}
                </span>
                {tx.reimbursedCents ? (
                  <div className="text-[10px] text-slate-500 line-through">
                    {formatCurrencyCents(tx.amountCents, {
                      signedExpense: isExpense,
                    })}
                  </div>
                ) : null}
              </div>
              {allowDelete && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Eliminare "${tx.customName}"?`)) {
                      void deleteTransaction(db, tx.id)
                    }
                  }}
                  aria-label={`Elimina ${tx.customName}`}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
