import { Check, FolderPlus, Plus, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  createMacroCategory,
  createSubcategory,
} from '../db/categoryService'
import { db } from '../db/database'
import { createRule } from '../db/ruleService'
import { CATEGORY_COLOR_PALETTE } from '../db/seed'
import { assignCategoryToTransactions } from '../db/transactionService'
import type { FlowKind, Transaction } from '../db/types'
import { useCategories } from '../hooks/useCategories'
import {
  doesRuleMatch,
  suggestRulePatternFromDescription,
} from '../utils/rulesEngine'

interface AssignCategorySheetProps {
  isOpen: boolean
  transactions: Transaction[]
  allUncategorized: Transaction[]
  /** Se valorizzato, apre direttamente lo step di proposta regola dopo un match da rinomina */
  initialRuleOnly?: {
    kind: FlowKind
    categoryId: string
    subcategoryId: string | null
    suggestedPattern: string
  } | null
  onClose: () => void
  onCompleted: (message: string) => void
}

export function AssignCategorySheet({
  isOpen,
  transactions,
  allUncategorized,
  initialRuleOnly,
  onClose,
  onCompleted,
}: AssignCategorySheetProps) {
  const firstTx = transactions[0]
  const flowKind: FlowKind = initialRuleOnly?.kind ?? firstTx?.type ?? 'expense'

  const { macros, subsByParent, byId } = useCategories(flowKind)

  const [selectedCatId, setSelectedCatId] = useState<string | null>(null)
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null)

  const [step, setStep] = useState<'pick' | 'rule'>('pick')
  const [rulePattern, setRulePattern] = useState('')
  const [applyRetroactive, setApplyRetroactive] = useState(true)

  // Creazione categoria al volo
  const [creatingCatMode, setCreatingCatMode] = useState<'none' | 'macro' | 'sub'>('none')
  const [newCatName, setNewCatName] = useState('')
  const [newCatColor, setNewCatColor] = useState<string>(CATEGORY_COLOR_PALETTE[0])
  const [newCatParentId, setNewCatParentId] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    setError(null)
    setCreatingCatMode('none')
    if (initialRuleOnly) {
      setSelectedCatId(initialRuleOnly.categoryId)
      setSelectedSubId(initialRuleOnly.subcategoryId)
      setRulePattern(initialRuleOnly.suggestedPattern)
      setApplyRetroactive(true)
      setStep('rule')
    } else {
      setSelectedCatId(firstTx?.categoryId ?? null)
      setSelectedSubId(firstTx?.subcategoryId ?? null)
      const baseText =
        firstTx?.originalDescription || firstTx?.customName || ''
      setRulePattern(suggestRulePatternFromDescription(baseText))
      setApplyRetroactive(true)
      setStep('pick')
    }
  }, [isOpen, initialRuleOnly, firstTx])

  const matchingUncategorizedCount = useMemo(() => {
    const clean = rulePattern.trim()
    if (!clean) return 0
    const selectedIds = new Set(transactions.map((t) => t.id))
    return allUncategorized.filter((tx) => {
      if (tx.type !== flowKind) return false
      if (selectedIds.has(tx.id)) return false
      return doesRuleMatch(`${tx.customName} ${tx.originalDescription}`, clean)
    }).length
  }, [rulePattern, allUncategorized, flowKind, transactions])

  if (!isOpen) return null

  const hasMixedTypes =
    !initialRuleOnly &&
    transactions.some((t) => t.type !== flowKind)

  const handleAssignOnly = async () => {
    if (!selectedCatId) {
      setError('Seleziona prima una categoria')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await assignCategoryToTransactions(
        db,
        transactions.map((t) => t.id),
        selectedCatId,
        selectedSubId,
      )
      setStep('rule')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore assegnazione')
    } finally {
      setSaving(false)
    }
  }

  const handleSkipRule = () => {
    const macro = selectedCatId ? byId.get(selectedCatId) : null
    const sub = selectedSubId ? byId.get(selectedSubId) : null
    const label = macro ? `${macro.name}${sub ? ` / ${sub.name}` : ''}` : ''
    onCompleted(
      `${transactions.length} moviment${transactions.length === 1 ? 'o assegnato' : 'i assegnati'} a ${label}`,
    )
    onClose()
  }

  const handleSaveRule = async () => {
    if (!selectedCatId) return
    if (!rulePattern.trim()) {
      setError('Inserisci il testo da cercare per la regola')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const { appliedCount } = await createRule(db, {
        pattern: rulePattern,
        kind: flowKind,
        categoryId: selectedCatId,
        subcategoryId: selectedSubId,
        applyToPastUncategorized: applyRetroactive,
      })

      if (appliedCount > 0) {
        onCompleted(
          `Regola "${rulePattern.trim()}" creata! Sistemati altri ${appliedCount} moviment${appliedCount === 1 ? 'o' : 'i'} in "Da categorizzare".`,
        )
      } else {
        onCompleted(`Regola "${rulePattern.trim()}" salvata per i prossimi movimenti.`)
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore salvataggio regola')
    } finally {
      setSaving(false)
    }
  }

  const handleCreateCategoryInline = async () => {
    const trimmed = newCatName.trim()
    if (!trimmed) {
      setError('Scrivi il nome della nuova categoria')
      return
    }
    setError(null)
    try {
      if (creatingCatMode === 'macro') {
        const created = await createMacroCategory(db, {
          name: trimmed,
          kind: flowKind,
          color: newCatColor,
        })
        setSelectedCatId(created.id)
        setSelectedSubId(null)
      } else if (creatingCatMode === 'sub') {
        const targetParent = newCatParentId || selectedCatId || macros[0]?.id
        if (!targetParent) return
        const created = await createSubcategory(db, {
          name: trimmed,
          parentId: targetParent,
        })
        setSelectedCatId(targetParent)
        setSelectedSubId(created.id)
      }
      setNewCatName('')
      setCreatingCatMode('none')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore creazione categoria')
    }
  }

  const selectedMacroSubs = selectedCatId
    ? (subsByParent.get(selectedCatId) ?? [])
    : []
  const chosenMacro = selectedCatId ? byId.get(selectedCatId) : null
  const chosenSub = selectedSubId ? byId.get(selectedSubId) : null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#151e1b] p-5 pb-7 shadow-2xl sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">
              {step === 'pick'
                ? transactions.length > 1
                  ? `Assegna a ${transactions.length} movimenti`
                  : 'Assegna categoria'
                : 'Creare una regola automatica?'}
            </h2>
            {!initialRuleOnly && firstTx && (
              <p className="truncate text-xs text-slate-400">
                {transactions.length === 1
                  ? firstTx.customName
                  : `${firstTx.customName} e altri ${transactions.length - 1}`}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="rounded-full bg-white/5 p-2 text-slate-300 hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {hasMixedTypes && (
          <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/15 px-3 py-2 text-xs text-amber-200">
            Hai selezionato sia Uscite che Entrate: seleziona solo movimenti dello
            stesso tipo per assegnarli insieme.
          </div>
        )}

        {step === 'pick' && !hasMixedTypes && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                Scegli categoria ({flowKind === 'expense' ? 'Uscite' : 'Entrate'}):
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCreatingCatMode(
                      creatingCatMode === 'macro' ? 'none' : 'macro',
                    )
                    setNewCatName('')
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-[11px] font-medium text-[#52c4a8]"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Nuova macro
                </button>
                {macros.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingCatMode(
                        creatingCatMode === 'sub' ? 'none' : 'sub',
                      )
                      setNewCatParentId(selectedCatId ?? macros[0].id)
                      setNewCatName('')
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-300"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Sottocat.
                  </button>
                )}
              </div>
            </div>

            {creatingCatMode !== 'none' && (
              <div className="space-y-2 rounded-xl border border-[#45b398]/30 bg-[#0d1311] p-3">
                <div className="text-[11px] font-medium text-[#52c4a8]">
                  {creatingCatMode === 'macro'
                    ? 'Nuova macrocategoria al volo'
                    : 'Nuova sottocategoria al volo'}
                </div>
                {creatingCatMode === 'sub' && (
                  <select
                    value={newCatParentId || selectedCatId || macros[0]?.id || ''}
                    onChange={(e) => setNewCatParentId(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#151e1b] px-2.5 py-2 text-xs text-white"
                  >
                    {macros.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="Nome..."
                    className="flex-1 rounded-lg border border-white/10 bg-[#151e1b] px-2.5 py-2 text-xs text-white focus:border-[#45b398] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateCategoryInline()}
                    className="rounded-lg bg-[#45b398] px-3 py-2 text-xs font-bold text-[#071612]"
                  >
                    Crea
                  </button>
                </div>
                {creatingCatMode === 'macro' && (
                  <div className="flex flex-wrap gap-1.5">
                    {CATEGORY_COLOR_PALETTE.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewCatColor(c)}
                        style={{ backgroundColor: c }}
                        className={`h-5 w-5 rounded-full ${
                          newCatColor === c ? 'ring-2 ring-white' : 'opacity-70'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {macros.map((m) => {
                const selected = selectedCatId === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedCatId(m.id)
                      setSelectedSubId(null)
                    }}
                    className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium transition ${
                      selected
                        ? 'bg-white/15 text-white ring-1 ring-[#45b398]'
                        : 'bg-[#0d1311] text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: m.color }}
                    />
                    {m.name}
                  </button>
                )
              })}
            </div>

            {selectedMacroSubs.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-[#0d1311]/70 p-3">
                <div className="mb-2 text-[11px] text-slate-400">
                  Sottocategoria (opzionale):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedMacroSubs.map((sub) => {
                    const selected = selectedSubId === sub.id
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() =>
                          setSelectedSubId(selected ? null : sub.id)
                        }
                        className={`rounded-full px-3 py-1.5 text-xs transition ${
                          selected
                            ? 'bg-[#45b398]/25 text-[#7de4ca] ring-1 ring-[#45b398]'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {sub.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={saving || !selectedCatId}
              onClick={() => void handleAssignOnly()}
              className="w-full rounded-2xl bg-[#45b398] py-3.5 text-sm font-bold text-[#071612] shadow-lg transition hover:bg-[#52c4a8] disabled:opacity-40"
            >
              Conferma categoria
            </button>
          </div>
        )}

        {step === 'rule' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
              <Check className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Assegnato a{' '}
                <strong>
                  {chosenMacro?.name}
                  {chosenSub ? ` / ${chosenSub.name}` : ''}
                </strong>
                . Vuoi riconoscerlo automaticamente in futuro?
              </span>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Se la descrizione contiene questo testo (modificabile):
              </label>
              <input
                type="text"
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                placeholder="Es. ntflx o netflix"
                className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3.5 py-3 text-sm text-white focus:border-[#45b398] focus:outline-none"
              />
              {firstTx?.originalDescription && (
                <p className="mt-1 truncate text-[11px] text-slate-500">
                  Testo originale: {firstTx.originalDescription}
                </p>
              )}
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-[#0d1311]/70 p-3 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={applyRetroactive}
                onChange={(e) => setApplyRetroactive(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#45b398]"
              />
              <span>
                Applica subito anche ai movimenti ancora in &ldquo;Da
                categorizzare&rdquo; che combaciano
                {matchingUncategorizedCount > 0 && (
                  <strong className="ml-1 text-[#6bd9be]">
                    ({matchingUncategorizedCount} trovat
                    {matchingUncategorizedCount === 1 ? 'o' : 'i'})
                  </strong>
                )}
              </span>
            </label>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveRule()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-[#45b398] py-3.5 text-sm font-bold text-[#071612] hover:bg-[#52c4a8] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                Salva regola
              </button>
              <button
                type="button"
                onClick={handleSkipRule}
                className="w-full rounded-2xl border border-white/15 bg-white/5 py-3.5 text-sm font-semibold text-slate-300 hover:bg-white/10"
              >
                Solo questa volta
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
