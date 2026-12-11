import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  EyeOff,
  MinusSquare,
  Pencil,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  Square,
  Tag,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { db } from '../db/database'
import {
  deleteTransaction,
  markTransactionsIgnored,
  renameTransactionAndRematch,
  restoreIgnoredTransaction,
  updateTransactionRecurring,
} from '../db/transactionService'
import type { Category, FlowKind, RecurringPeriod, Transaction } from '../db/types'
import { useCategories } from '../hooks/useCategories'
import {
  formatSplitSummaryText,
  getEffectiveAmountCents,
} from '../utils/aggregations'
import { formatCurrencyCents, formatShortItalianDate } from '../utils/format'
import {
  normalizeTextForRule,
  suggestRulePatternFromDescription,
} from '../utils/rulesEngine'
import { groupSimilarUncategorized } from '../utils/uncategorizedGrouping'
import { AssignCategorySheet } from './AssignCategorySheet'
import { SplitTransactionSheet } from './SplitTransactionSheet'

export type MovementsSubTab = 'uncategorized' | 'all' | 'ignored'

interface MovementsViewProps {
  transactions: Transaction[]
  categoriesById: Map<string, Category>
  subTab: MovementsSubTab
  onChangeSubTab: (tab: MovementsSubTab) => void
}

export function MovementsView({
  transactions,
  categoriesById,
  subTab,
  onChangeSubTab,
}: MovementsViewProps) {
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({})
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [renameNote, setRenameNote] = useState('')
  const [toast, setToast] = useState<string | null>(null)

  const { macros: expenseMacros, subsByParent } = useCategories('expense')
  const [splitTx, setSplitTx] = useState<Transaction | null>(null)
  const [sheetTxs, setSheetTxs] = useState<Transaction[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [initialRuleOnly, setInitialRuleOnly] = useState<{
    kind: FlowKind
    categoryId: string
    subcategoryId: string | null
    suggestedPattern: string
  } | null>(null)

  const uncategorized = useMemo(
    () => transactions.filter((t) => t.status === 'uncategorized'),
    [transactions],
  )
  const ignored = useMemo(
    () => transactions.filter((t) => t.status === 'ignored'),
    [transactions],
  )
  const visibleBase = useMemo(() => {
    if (subTab === 'uncategorized') return uncategorized
    if (subTab === 'ignored') return ignored
    return transactions.filter((t) => t.status !== 'ignored')
  }, [subTab, transactions, uncategorized, ignored])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return visibleBase
    return visibleBase.filter(
      (tx) =>
        tx.customName.toLowerCase().includes(q) ||
        tx.originalDescription.toLowerCase().includes(q) ||
        (tx.note && tx.note.toLowerCase().includes(q)),
    )
  }, [visibleBase, search])

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const groupedUncategorized = useMemo(
    () =>
      subTab === 'uncategorized' ? groupSimilarUncategorized(filtered) : [],
    [subTab, filtered],
  )

  const toggleGroupExpanded = (groupKey: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }))
  }

  const toggleGroupSelection = (itemIds: string[]) => {
    const allSelected = itemIds.every((id) => selectedSet.has(id))
    setSelectedIds((prev) => {
      if (allSelected) {
        const removeSet = new Set(itemIds)
        return prev.filter((id) => !removeSet.has(id))
      }
      const next = new Set(prev)
      for (const id of itemIds) next.add(id)
      return [...next]
    })
  }

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 3500)
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const selectSimilarTo = (tx: Transaction) => {
    const targetNorm = normalizeTextForRule(tx.customName, false)
    const targetOrig = normalizeTextForRule(tx.originalDescription, false)
    const matches = filtered
      .filter((other) => {
        if (other.type !== tx.type) return false
        const otherNorm = normalizeTextForRule(other.customName, false)
        const otherOrig = normalizeTextForRule(other.originalDescription, false)
        return (
          (targetNorm && otherNorm === targetNorm) ||
          (targetOrig && otherOrig === targetOrig)
        )
      })
      .map((m) => m.id)

    setSelectedIds(matches)
  }

  const handleRenameSubmit = async (tx: Transaction) => {
    if (!renameText.trim()) return
    const { matchedRule } = await renameTransactionAndRematch(
      db,
      tx.id,
      renameText,
      { note: renameNote },
    )
    setRenamingId(null)

    if (matchedRule) {
      const macro = categoriesById.get(matchedRule.categoryId)
      const sub = matchedRule.subcategoryId
        ? categoriesById.get(matchedRule.subcategoryId)
        : null
      showToast(
        `Riconosciuto automaticamente → ${macro?.name ?? ''}${sub ? ` / ${sub.name}` : ''}`,
      )

      // Se la descrizione originale è diversa dal nuovo nome (es. "PAGAMENTO *NTFLX*"),
      // proponi di creare una regola sulla descrizione originale per i prossimi addebiti
      const origSuggestion = suggestRulePatternFromDescription(
        tx.originalDescription,
      )
      if (
        origSuggestion &&
        normalizeTextForRule(tx.originalDescription, false) !==
          normalizeTextForRule(renameText, false)
      ) {
        setSheetTxs([tx])
        setInitialRuleOnly({
          kind: tx.type,
          categoryId: matchedRule.categoryId,
          subcategoryId: matchedRule.subcategoryId,
          suggestedPattern: origSuggestion,
        })
        setSheetOpen(true)
      }
    } else if (tx.status === 'uncategorized') {
      showToast('Nome aggiornato (nessuna regola combacia ancora)')
    } else {
      showToast('Movimento aggiornato')
    }
  }

  const openAssignFor = (txs: Transaction[]) => {
    setInitialRuleOnly(null)
    setSheetTxs(txs)
    setSheetOpen(true)
  }

  const handleBulkIgnore = async () => {
    await markTransactionsIgnored(db, selectedIds)
    showToast(`${selectedIds.length} movimenti segnati come da ignorare`)
    setSelectedIds([])
  }

  return (
    <div className="space-y-3.5 pb-16">
      <header>
        <h1 className="text-xl font-bold text-white">Movimenti</h1>
        <p className="text-xs text-slate-400">
          Assegna categorie, rinomina o gestisci in blocco
        </p>
      </header>

      {/* Sotto-tab */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-[#261a17] p-1">
        <button
          type="button"
          onClick={() => {
            onChangeSubTab('uncategorized')
            setSelectedIds([])
          }}
          className={`rounded-xl py-2 text-xs font-semibold transition ${
            subTab === 'uncategorized'
              ? 'bg-amber-500/20 text-amber-200'
              : 'text-slate-400'
          }`}
        >
          Da categ. ({uncategorized.length})
        </button>
        <button
          type="button"
          onClick={() => {
            onChangeSubTab('all')
            setSelectedIds([])
          }}
          className={`rounded-xl py-2 text-xs font-semibold transition ${
            subTab === 'all'
              ? 'bg-[#f59e0b]/20 text-[#fcd34d]'
              : 'text-slate-400'
          }`}
        >
          Tutti ({transactions.length - ignored.length})
        </button>
        <button
          type="button"
          onClick={() => {
            onChangeSubTab('ignored')
            setSelectedIds([])
          }}
          className={`rounded-xl py-2 text-xs font-semibold transition ${
            subTab === 'ignored'
              ? 'bg-white/15 text-white'
              : 'text-slate-400'
          }`}
        >
          Ignorati ({ignored.length})
        </button>
      </div>

      {toast && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
          <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* Ricerca */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cerca per nome o descrizione banca..."
          className="w-full rounded-xl border border-white/10 bg-[#261a17] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-[#f59e0b] focus:outline-none"
        />
      </div>

      {/* Azioni selezione rapida in Da categorizzare */}
      {subTab === 'uncategorized' && filtered.length > 0 && (
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>
            {selectedIds.length > 0
              ? `${selectedIds.length} selezionati`
              : `${groupedUncategorized.length} voci · simili entro 10 € raggruppati`}
          </span>
          <button
            type="button"
            onClick={() =>
              setSelectedIds(
                selectedIds.length === filtered.length
                  ? []
                  : filtered.map((t) => t.id),
              )
            }
            className="font-medium text-[#fbbf24]"
          >
            {selectedIds.length === filtered.length
              ? 'Deseleziona tutti'
              : 'Seleziona tutti'}
          </button>
        </div>
      )}

      {/* Lista */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#261a17]/50 p-6 text-center text-sm text-slate-400">
          {subTab === 'uncategorized'
            ? 'Ottimo! Nessun movimento da categorizzare.'
            : subTab === 'ignored'
              ? 'Nessun movimento ignorato (giroconti, trasferimenti interni).'
              : 'Nessun movimento trovato.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {(() => {
            const renderTransactionCard = (
              tx: Transaction,
              insideGroup = false,
            ) => {
              const macro = tx.categoryId
                ? categoriesById.get(tx.categoryId)
                : null
              const sub = tx.subcategoryId
                ? categoriesById.get(tx.subcategoryId)
                : null
              const isExpense = tx.type === 'expense'
              const isSelected = selectedSet.has(tx.id)
              const isRenaming = renamingId === tx.id
              const splitSummary = formatSplitSummaryText(
                tx,
                categoriesById,
                formatCurrencyCents,
              )

              return (
                <div
                  key={tx.id}
                  className={`rounded-2xl border p-3.5 transition ${
                    isSelected
                      ? 'border-[#f59e0b] bg-[#31201b]'
                      : insideGroup
                        ? 'border-white/10 bg-[#1b1210]/70'
                        : 'border-white/10 bg-[#261a17]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-start gap-2.5">
                      {subTab === 'uncategorized' && (
                        <button
                          type="button"
                          onClick={() => toggleSelect(tx.id)}
                          aria-label={`Seleziona ${tx.customName}`}
                          className="mt-0.5 text-slate-400 hover:text-[#fbbf24]"
                        >
                          {isSelected ? (
                            <CheckSquare className="h-5 w-5 text-[#fbbf24]" />
                          ) : (
                            <Square className="h-5 w-5" />
                          )}
                        </button>
                      )}

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                tx.status === 'ignored'
                                  ? '#64748B'
                                  : (macro?.color ?? '#F59E0B'),
                            }}
                          />
                          <span className="truncate text-sm font-semibold text-white">
                            {tx.customName}
                          </span>
                        </div>

                        {tx.originalDescription &&
                          tx.originalDescription !== tx.customName && (
                            <div className="mt-0.5 truncate text-[11px] text-slate-500">
                              Banca: {tx.originalDescription}
                            </div>
                          )}

                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                          <span>{formatShortItalianDate(tx.date)}</span>
                          <span>·</span>
                          {tx.status === 'ignored' ? (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
                              Ignorato
                            </span>
                          ) : macro ? (
                            <span className="text-slate-300">
                              {macro.name}
                              {sub ? ` / ${sub.name}` : ''}
                            </span>
                          ) : (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                              Da categorizzare
                            </span>
                          )}
                        </div>

                        {splitSummary && (
                          <div className="mt-1 text-[11px] font-medium text-[#fbbf24]">
                            {splitSummary}
                          </div>
                        )}

                        {tx.note && (
                          <div className="mt-1 text-[11px] text-slate-400">
                            Nota: {tx.note}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      <span
                        className={`text-sm font-bold ${
                          tx.status === 'ignored'
                            ? 'text-slate-500 line-through'
                            : isExpense
                              ? 'text-rose-300'
                              : 'text-emerald-300'
                        }`}
                      >
                        {formatCurrencyCents(getEffectiveAmountCents(tx), {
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
                  </div>

                  {/* Form inline rinomina + rematch */}
                  {isRenaming ? (
                    <div className="mt-3 space-y-2 rounded-xl border border-[#f59e0b]/30 bg-[#1b1210] p-2.5">
                      <div className="text-[11px] text-[#fbbf24]">
                        Dai un nome (es. &ldquo;Netflix&rdquo;): se esiste una
                        regola, assegna la categoria da sola.
                      </div>
                      <input
                        type="text"
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleRenameSubmit(tx)
                        }}
                        autoFocus
                        placeholder="Nome personalizzato..."
                        className="w-full rounded-lg border border-white/10 bg-[#261a17] px-3 py-2 text-sm text-white focus:border-[#f59e0b] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={renameNote}
                        onChange={(e) => setRenameNote(e.target.value)}
                        placeholder="Nota opzionale (es. cosa hai comprato su PayPal)"
                        className="w-full rounded-lg border border-white/10 bg-[#261a17] px-3 py-1.5 text-xs text-white focus:border-[#f59e0b] focus:outline-none"
                      />
                      {tx.type === 'expense' && tx.status !== 'ignored' && (
                        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-slate-300">
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={tx.isRecurring}
                              onChange={(e) =>
                                void updateTransactionRecurring(
                                  db,
                                  tx.id,
                                  e.target.checked,
                                  tx.recurringPeriod ?? 'monthly',
                                )
                              }
                              className="h-3.5 w-3.5 accent-[#f59e0b]"
                            />
                            <span>Spesa fissa / ricorrente</span>
                          </label>
                          {tx.isRecurring && (
                            <select
                              value={tx.recurringPeriod ?? 'monthly'}
                              onChange={(e) =>
                                void updateTransactionRecurring(
                                  db,
                                  tx.id,
                                  true,
                                  e.target.value as RecurringPeriod,
                                )
                              }
                              className="rounded-lg border border-white/10 bg-[#261a17] px-2 py-1 text-[11px] text-white"
                            >
                              <option value="monthly">Mensile</option>
                              <option value="yearly">Annuale</option>
                              <option value="weekly">Settimanale</option>
                            </select>
                          )}
                        </div>
                      )}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-slate-300"
                        >
                          Annulla
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRenameSubmit(tx)}
                          className="rounded-lg bg-[#f59e0b] px-3 py-1.5 text-xs font-bold text-[#1b1210]"
                        >
                          Salva nome
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {tx.status !== 'ignored' && (
                        <button
                          type="button"
                          onClick={() => openAssignFor([tx])}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#f59e0b]/15 px-2.5 py-1.5 text-xs font-semibold text-[#fcd34d] hover:bg-[#f59e0b]/25"
                        >
                          <Tag className="h-3.5 w-3.5" />
                          {macro ? 'Cambia categoria' : 'Scegli categoria'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(tx.id)
                          setRenameText(tx.customName)
                          setRenameNote(tx.note ?? '')
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Rinomina
                      </button>

                      {subTab === 'uncategorized' && !insideGroup && (
                        <button
                          type="button"
                          onClick={() => selectSimilarTo(tx)}
                          className="rounded-xl bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                        >
                          Seleziona simili
                        </button>
                      )}

                      {tx.type === 'expense' && tx.status !== 'ignored' && (
                        <button
                          type="button"
                          onClick={() => setSplitTx(tx)}
                          className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs ${
                            tx.reimbursedCents ||
                            (tx.splits && tx.splits.length > 0)
                              ? 'bg-[#f59e0b]/20 font-semibold text-[#fcd34d]'
                              : 'bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          <Scissors className="h-3.5 w-3.5" />
                          Dividi
                        </button>
                      )}

                      {tx.status === 'ignored' ? (
                        <button
                          type="button"
                          onClick={() => void restoreIgnoredTransaction(db, tx)}
                          className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Ripristina
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void markTransactionsIgnored(db, [tx.id])}
                          title="Segna come giroconto o movimento interno da ignorare"
                          className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-1.5 text-xs text-slate-400 hover:bg-white/10"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                          Ignora
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Eliminare "${tx.customName}"?`)) {
                            void deleteTransaction(db, tx.id)
                          }
                        }}
                        aria-label={`Elimina ${tx.customName}`}
                        className="ml-auto rounded-xl p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              )
            }

            if (subTab !== 'uncategorized') {
              return filtered.map((tx) => renderTransactionCard(tx))
            }

            return groupedUncategorized.map((group) => {
              if (group.items.length === 1) {
                return renderTransactionCard(group.items[0])
              }

              const isExpanded = Boolean(expandedGroups[group.key])
              const isExpense = group.type === 'expense'
              const itemIds = group.items.map((t) => t.id)
              const selectedCount = itemIds.filter((id) =>
                selectedSet.has(id),
              ).length
              const allSelected = selectedCount === group.items.length
              const someSelected = selectedCount > 0 && !allSelected
              const rangeLabel =
                group.minAmountCents === group.maxAmountCents
                  ? formatCurrencyCents(group.minAmountCents, {
                      signedExpense: isExpense,
                      showPlus: !isExpense,
                    })
                  : `${formatCurrencyCents(group.minAmountCents, {
                      signedExpense: isExpense,
                      showPlus: !isExpense,
                    })} / ${formatCurrencyCents(group.maxAmountCents, {
                      signedExpense: isExpense,
                      showPlus: !isExpense,
                    })}`
              const dateRangeLabel =
                group.minDate === group.maxDate
                  ? formatShortItalianDate(group.maxDate)
                  : `${formatShortItalianDate(group.minDate)} – ${formatShortItalianDate(group.maxDate)}`

              return (
                <div
                  key={group.key}
                  className={`rounded-2xl border p-3.5 transition ${
                    allSelected
                      ? 'border-[#f59e0b] bg-[#31201b]'
                      : 'border-white/10 bg-[#261a17]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggleGroupSelection(itemIds)}
                        aria-label={`Seleziona gruppo ${group.displayName}`}
                        className="mt-0.5 text-slate-400 hover:text-[#fbbf24]"
                      >
                        {allSelected ? (
                          <CheckSquare className="h-5 w-5 text-[#fbbf24]" />
                        ) : someSelected ? (
                          <MinusSquare className="h-5 w-5 text-[#fbbf24]" />
                        ) : (
                          <Square className="h-5 w-5" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: '#F59E0B' }}
                          />
                          <span className="truncate text-sm font-semibold text-white">
                            {group.displayName}
                          </span>
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                            × {group.items.length}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                          <span>{dateRangeLabel}</span>
                          <span>·</span>
                          <span>{group.items.length} movimenti simili</span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      <span
                        className={`text-sm font-bold ${
                          isExpense ? 'text-rose-300' : 'text-emerald-300'
                        }`}
                      >
                        {rangeLabel}
                      </span>
                      <div className="text-[10px] text-slate-500">cad.</div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openAssignFor(group.items)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#f59e0b]/15 px-2.5 py-1.5 text-xs font-semibold text-[#fcd34d] hover:bg-[#f59e0b]/25"
                    >
                      <Tag className="h-3.5 w-3.5" />
                      Categoria ({group.items.length})
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await markTransactionsIgnored(db, itemIds)
                        showToast(
                          `${group.items.length} movimenti segnati come da ignorare`,
                        )
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-1.5 text-xs text-slate-400 hover:bg-white/10"
                    >
                      <EyeOff className="h-3.5 w-3.5" />
                      Ignora tutti
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleGroupExpanded(group.key)}
                      className="ml-auto inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                    >
                      <span>{isExpanded ? 'Nascondi' : 'Vedi singoli'}</span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="mt-3 space-y-2 border-t border-white/10 pt-2.5">
                      {group.items.map((tx) =>
                        renderTransactionCard(tx, true),
                      )}
                    </div>
                  )}
                </div>
              )
            })
          })()}
        </div>
      )}

      {/* Barra flottante azioni in blocco */}
      {selectedIds.length > 0 && (
        <div className="fixed inset-x-4 bottom-20 z-30 mx-auto flex max-w-lg items-center justify-between gap-2 rounded-2xl border border-[#f59e0b]/40 bg-[#31201b] p-3 shadow-2xl">
          <span className="text-xs font-semibold text-white">
            {selectedIds.length} selezionat
            {selectedIds.length === 1 ? 'o' : 'i'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const selectedTxs = transactions.filter((t) =>
                  selectedSet.has(t.id),
                )
                openAssignFor(selectedTxs)
              }}
              className="rounded-xl bg-[#f59e0b] px-3 py-2 text-xs font-bold text-[#1b1210]"
            >
              Assegna categoria
            </button>
            <button
              type="button"
              onClick={() => void handleBulkIgnore()}
              className="rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-slate-200"
            >
              Ignora
            </button>
          </div>
        </div>
      )}

      <AssignCategorySheet
        isOpen={sheetOpen}
        transactions={sheetTxs}
        allUncategorized={uncategorized}
        initialRuleOnly={initialRuleOnly}
        onClose={() => {
          setSheetOpen(false)
          setInitialRuleOnly(null)
        }}
        onCompleted={(msg) => {
          showToast(msg)
          setSelectedIds([])
        }}
      />

      <SplitTransactionSheet
        transaction={splitTx}
        expenseMacros={expenseMacros}
        subsByParent={subsByParent}
        categoriesById={categoriesById}
        onClose={() => setSplitTx(null)}
        onSaved={(msg) => showToast(msg)}
      />
    </div>
  )
}
