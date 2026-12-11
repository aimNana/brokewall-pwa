import { Plus, RotateCcw, Scissors, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../db/database'
import { updateTransactionSplit } from '../db/transactionService'
import type { Category, Transaction, TransactionSplit } from '../db/types'
import { formatCurrencyCents, parseItalianAmountToCents } from '../utils/format'

interface SplitTransactionSheetProps {
  transaction: Transaction | null
  expenseMacros: Category[]
  subsByParent: Map<string, Category[]>
  categoriesById: Map<string, Category>
  onClose: () => void
  onSaved: (message: string) => void
}

interface DraftSplit {
  id: string
  categoryId: string
  subcategoryId: string | null
  amountInput: string
}

export function SplitTransactionSheet({
  transaction,
  expenseMacros,
  subsByParent,
  categoriesById,
  onClose,
  onSaved,
}: SplitTransactionSheetProps) {
  const [reimbursedInput, setReimbursedInput] = useState('')
  const [draftSplits, setDraftSplits] = useState<DraftSplit[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!transaction) return
    setError(null)
    setReimbursedInput(
      transaction.reimbursedCents
        ? (transaction.reimbursedCents / 100).toFixed(2).replace('.', ',')
        : '',
    )
    setDraftSplits(
      (transaction.splits ?? []).map((s) => ({
        id: s.id,
        categoryId: s.categoryId ?? expenseMacros[0]?.id ?? '',
        subcategoryId: s.subcategoryId,
        amountInput: (s.amountCents / 100).toFixed(2).replace('.', ','),
      })),
    )
  }, [transaction, expenseMacros])

  const parsedReimbursedCents = useMemo(() => {
    if (!reimbursedInput.trim()) return 0
    return parseItalianAmountToCents(reimbursedInput) ?? -1
  }, [reimbursedInput])

  const parsedSplits = useMemo(
    () =>
      draftSplits.map((d) => ({
        ...d,
        cents: d.amountInput.trim()
          ? (parseItalianAmountToCents(d.amountInput) ?? -1)
          : 0,
      })),
    [draftSplits],
  )

  if (!transaction) return null

  const netCents =
    parsedReimbursedCents >= 0
      ? Math.max(0, transaction.amountCents - parsedReimbursedCents)
      : transaction.amountCents
  const splitsTotalCents = parsedSplits.reduce(
    (sum, s) => sum + (s.cents > 0 ? s.cents : 0),
    0,
  )
  const remainderCents = netCents - splitsTotalCents
  const originalMacro = transaction.categoryId
    ? categoriesById.get(transaction.categoryId)
    : null

  const handleAddSplit = () => {
    const defaultCat =
      expenseMacros.find((m) => m.id !== transaction.categoryId)?.id ??
      expenseMacros[0]?.id ??
      ''
    setDraftSplits((prev) => [
      ...prev,
      {
        id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        categoryId: defaultCat,
        subcategoryId: null,
        amountInput: '',
      },
    ])
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (parsedReimbursedCents < 0) {
      setError('Importo rimborsato non valido.')
      return
    }
    if (parsedReimbursedCents >= transaction.amountCents) {
      setError(
        'La quota rimborsata deve essere inferiore al totale (altrimenti usa "Ignora").',
      )
      return
    }
    if (parsedSplits.some((s) => s.cents < 0)) {
      setError('Controlla gli importi delle parti divise.')
      return
    }
    if (splitsTotalCents > netCents) {
      setError('La somma delle parti supera la quota netta a tuo carico.')
      return
    }

    const finalSplits: TransactionSplit[] = parsedSplits
      .filter((s) => s.cents > 0 && s.categoryId)
      .map((s) => ({
        id: s.id,
        categoryId: s.categoryId,
        subcategoryId: s.subcategoryId,
        amountCents: s.cents,
      }))

    setSaving(true)
    try {
      await updateTransactionSplit(db, transaction.id, {
        reimbursedCents: parsedReimbursedCents,
        splits: finalSplits,
      })
      onSaved('Divisione movimento salvata')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore nel salvataggio')
    } finally {
      setSaving(false)
    }
  }

  const handleReset = async () => {
    setSaving(true)
    try {
      await updateTransactionSplit(db, transaction.id, {
        reimbursedCents: 0,
        splits: [],
      })
      onSaved('Divisione rimossa: ripristinato importo intero')
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#261a17] p-5 pb-7 shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Scissors className="h-5 w-5 text-[#fbbf24]" />
            <div>
              <h2 className="text-base font-bold text-white">
                Dividi {formatCurrencyCents(transaction.amountCents)}
              </h2>
              <p className="max-w-[240px] truncate text-xs text-slate-400">
                {transaction.customName}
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

        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {/* Quota rimborsata */}
          <div className="rounded-2xl border border-white/10 bg-[#1b1210]/70 p-3.5 space-y-2">
            <label className="block text-xs font-semibold text-white">
              Quota che ti restituiranno (opzionale)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={reimbursedInput}
              onChange={(e) => setReimbursedInput(e.target.value)}
              placeholder="Es. 75,00 (su una cena da 100 €)"
              className="w-full rounded-xl border border-white/10 bg-[#261a17] px-3 py-2.5 text-sm text-white focus:border-[#f59e0b] focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400">
                Dividi alla pari:
              </span>
              {[2, 3, 4].map((people) => {
                const myShare = Math.round(transaction.amountCents / people)
                const othersShare = transaction.amountCents - myShare
                return (
                  <button
                    key={people}
                    type="button"
                    onClick={() =>
                      setReimbursedInput(
                        (othersShare / 100).toFixed(2).replace('.', ','),
                      )
                    }
                    className="rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                  >
                    ÷ {people}
                  </button>
                )
              })}
              {reimbursedInput && (
                <button
                  type="button"
                  onClick={() => setReimbursedInput('')}
                  className="ml-auto text-[11px] text-slate-400 hover:text-slate-200"
                >
                  Azzera
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              Spesa netta a tuo carico:{' '}
              <strong className="text-[#fcd34d]">
                {formatCurrencyCents(netCents)}
              </strong>
            </p>
          </div>

          {/* Divisione in più categorie */}
          <div className="rounded-2xl border border-white/10 bg-[#1b1210]/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                Assegna una parte ad altre categorie
              </span>
              <button
                type="button"
                onClick={handleAddSplit}
                className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-[#fcd34d] hover:bg-white/10"
              >
                <Plus className="h-3.5 w-3.5" />
                Aggiungi parte
              </button>
            </div>

            {draftSplits.map((sp) => {
              const subs = subsByParent.get(sp.categoryId) ?? []
              return (
                <div
                  key={sp.id}
                  className="space-y-2 rounded-xl border border-white/10 bg-[#261a17] p-2.5"
                >
                  <div className="flex gap-2">
                    <select
                      value={sp.categoryId}
                      onChange={(e) =>
                        setDraftSplits((prev) =>
                          prev.map((x) =>
                            x.id === sp.id
                              ? {
                                  ...x,
                                  categoryId: e.target.value,
                                  subcategoryId: null,
                                }
                              : x,
                          ),
                        )
                      }
                      className="flex-1 rounded-lg border border-white/10 bg-[#1b1210] px-2.5 py-2 text-xs text-white"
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
                      value={sp.amountInput}
                      onChange={(e) =>
                        setDraftSplits((prev) =>
                          prev.map((x) =>
                            x.id === sp.id
                              ? { ...x, amountInput: e.target.value }
                              : x,
                          ),
                        )
                      }
                      placeholder="€"
                      className="w-24 rounded-lg border border-white/10 bg-[#1b1210] px-2.5 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDraftSplits((prev) =>
                          prev.filter((x) => x.id !== sp.id),
                        )
                      }
                      className="rounded-lg p-2 text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {subs.length > 0 && (
                    <select
                      value={sp.subcategoryId ?? ''}
                      onChange={(e) =>
                        setDraftSplits((prev) =>
                          prev.map((x) =>
                            x.id === sp.id
                              ? {
                                  ...x,
                                  subcategoryId: e.target.value || null,
                                }
                              : x,
                          ),
                        )
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#1b1210] px-2.5 py-1.5 text-[11px] text-slate-200"
                    >
                      <option value="">Sottocategoria (opzionale)</option>
                      {subs.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )
            })}

            <div className="text-xs text-slate-300">
              Resta in{' '}
              <strong>
                {originalMacro?.name ?? 'Da categorizzare'}
              </strong>
              :{' '}
              <strong
                className={
                  remainderCents < 0 ? 'text-rose-300' : 'text-[#fcd34d]'
                }
              >
                {formatCurrencyCents(remainderCents)}
              </strong>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-2xl bg-[#f59e0b] py-3 text-sm font-bold text-[#1b1210] hover:bg-[#fbbf24]"
            >
              Salva divisione
            </button>
            {(transaction.reimbursedCents ||
              (transaction.splits && transaction.splits.length > 0)) && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleReset()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 py-3 text-sm font-semibold text-rose-300 hover:bg-rose-500/10"
              >
                <RotateCcw className="h-4 w-4" />
                Togli divisione
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
