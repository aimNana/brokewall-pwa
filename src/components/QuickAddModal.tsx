import { Check, FolderPlus, Plus, Scissors, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createMacroCategory,
  createSubcategory,
} from '../db/categoryService'
import { db } from '../db/database'
import { CATEGORY_COLOR_PALETTE } from '../db/seed'
import { createManualTransaction } from '../db/transactionService'
import type { FlowKind } from '../db/types'
import { useCategories } from '../hooks/useCategories'
import { useRules } from '../hooks/useRules'
import {
  formatCurrencyCents,
  getTodayIsoDate,
  parseItalianAmountToCents,
} from '../utils/format'
import { parseQuickMovementInput } from '../utils/quickEntry'
import { findMatchingRule } from '../utils/rulesEngine'

interface QuickAddModalProps {
  isOpen: boolean
  onClose: () => void
}

export function QuickAddModal({ isOpen, onClose }: QuickAddModalProps) {
  const [name, setName] = useState('')
  const [type, setType] = useState<FlowKind>('expense')
  const [amountInput, setAmountInput] = useState('')
  const [date, setDate] = useState(getTodayIsoDate)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [subcategoryId, setSubcategoryId] = useState<string | null>(null)
  const [manualOverride, setManualOverride] = useState(false)
  const [note, setNote] = useState('')
  const [showSplitBox, setShowSplitBox] = useState(false)
  const [reimbursedInput, setReimbursedInput] = useState('')

  // Creazione categoria al volo
  const [creatingCatMode, setCreatingCatMode] = useState<'none' | 'macro' | 'sub'>('none')
  const [newCatName, setNewCatName] = useState('')
  const [newCatColor, setNewCatColor] = useState<string>(CATEGORY_COLOR_PALETTE[0])
  const [newCatParentId, setNewCatParentId] = useState<string>('')

  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const nameInputRef = useRef<HTMLInputElement>(null)
  const { macros, subsByParent, byId } = useCategories(type)
  const { rules } = useRules()

  useEffect(() => {
    if (isOpen) {
      setError(null)
      setTimeout(() => nameInputRef.current?.focus(), 60)
    }
  }, [isOpen])

  const handleChangeType = (nextType: FlowKind) => {
    if (nextType === type) return
    setType(nextType)
    setCategoryId(null)
    setSubcategoryId(null)
    setManualOverride(false)
    setCreatingCatMode('none')
  }

  // Parsing live di input rapido tipo "just eat 15" se il campo importo è vuoto
  const parsedQuick = useMemo(() => {
    if (amountInput.trim() !== '') return null
    const parsed = parseQuickMovementInput(name)
    return parsed.amountCents !== null ? parsed : null
  }, [name, amountInput])

  const effectiveType: FlowKind =
    amountInput.trim() === '' && parsedQuick?.inferredType
      ? parsedQuick.inferredType
      : type

  const effectiveNameForRule = parsedQuick ? parsedQuick.name : name.trim()

  const autoMatchedRule = useMemo(() => {
    if (!effectiveNameForRule) return null
    return findMatchingRule(effectiveNameForRule, effectiveType, rules)
  }, [effectiveNameForRule, effectiveType, rules])

  // Categoria attiva in UI: manuale se scelta dall'utente, altrimenti proposta dalla regola
  const activeCategoryId = manualOverride
    ? categoryId
    : (autoMatchedRule?.categoryId ?? null)
  const activeSubcategoryId = manualOverride
    ? subcategoryId
    : (autoMatchedRule?.subcategoryId ?? null)

  if (!isOpen) return null

  const resetForNext = () => {
    setName('')
    setAmountInput('')
    setNote('')
    setReimbursedInput('')
    setShowSplitBox(false)
    setCategoryId(null)
    setSubcategoryId(null)
    setManualOverride(false)
    setError(null)
    setTimeout(() => nameInputRef.current?.focus(), 40)
  }

  const handleSave = async (keepOpen: boolean) => {
    setError(null)
    let finalName = name.trim()
    let finalAmountCents: number | null = null
    let finalType = effectiveType

    if (amountInput.trim()) {
      finalAmountCents = parseItalianAmountToCents(amountInput)
    } else if (parsedQuick) {
      finalName = parsedQuick.name
      finalAmountCents = parsedQuick.amountCents
      if (parsedQuick.inferredType) finalType = parsedQuick.inferredType
    }

    if (!finalName) {
      setError('Inserisci il nome del movimento')
      return
    }
    if (finalAmountCents === null) {
      setError('Inserisci un importo valido (es. 15 o 15,50)')
      return
    }

    let finalReimbursedCents = 0
    if (finalType === 'expense' && reimbursedInput.trim()) {
      const parsedReimb = parseItalianAmountToCents(reimbursedInput)
      if (parsedReimb === null || parsedReimb >= finalAmountCents) {
        setError(
          'La quota rimborsata deve essere valida e inferiore al totale pagato',
        )
        return
      }
      finalReimbursedCents = parsedReimb
    }

    setSaving(true)
    try {
      const saved = await createManualTransaction(db, {
        name: finalName,
        amountCents: finalAmountCents,
        type: finalType,
        date,
        categoryId: activeCategoryId,
        subcategoryId: activeSubcategoryId,
        note,
        reimbursedCents: finalReimbursedCents || undefined,
      })

      const savedCat = saved.categoryId ? byId.get(saved.categoryId) : null
      const savedSub = saved.subcategoryId ? byId.get(saved.subcategoryId) : null
      const catLabel = savedCat
        ? `${savedCat.name}${savedSub ? ` / ${savedSub.name}` : ''}`
        : 'Da categorizzare'

      if (keepOpen) {
        setToast(
          `Salvato: ${finalName} (${formatCurrencyCents(finalAmountCents)}) → ${catLabel}`,
        )
        resetForNext()
        setTimeout(() => setToast(null), 2800)
      } else {
        resetForNext()
        onClose()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore nel salvataggio')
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
          kind: effectiveType,
          color: newCatColor,
        })
        setCategoryId(created.id)
        setSubcategoryId(null)
        setManualOverride(true)
      } else if (creatingCatMode === 'sub') {
        const targetParent = newCatParentId || activeCategoryId || macros[0]?.id
        if (!targetParent) {
          setError('Crea prima una macrocategoria')
          return
        }
        const created = await createSubcategory(db, {
          name: trimmed,
          parentId: targetParent,
        })
        setCategoryId(targetParent)
        setSubcategoryId(created.id)
        setManualOverride(true)
      }
      setNewCatName('')
      setCreatingCatMode('none')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore creazione categoria')
    }
  }

  const selectedMacroSubs = activeCategoryId
    ? (subsByParent.get(activeCategoryId) ?? [])
    : []

  const matchedMacro = autoMatchedRule ? byId.get(autoMatchedRule.categoryId) : null
  const matchedSub = autoMatchedRule?.subcategoryId
    ? byId.get(autoMatchedRule.subcategoryId)
    : null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#151e1b] p-5 pb-7 shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Nuovo movimento</h2>
            <p className="text-xs text-slate-400">
              Anche rapido: es. &ldquo;Just Eat - 15&rdquo;
            </p>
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

        {toast && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-300">
            <Check className="h-4 w-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void handleSave(true)
          }}
          className="space-y-3.5"
        >
          {/* Tipo Entrata / Uscita */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#0d1311] p-1">
            <button
              type="button"
              onClick={() => handleChangeType('expense')}
              className={`rounded-xl py-2.5 text-sm font-semibold transition-colors ${
                effectiveType === 'expense'
                  ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Uscita
            </button>
            <button
              type="button"
              onClick={() => handleChangeType('income')}
              className={`rounded-xl py-2.5 text-sm font-semibold transition-colors ${
                effectiveType === 'income'
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Entrata
            </button>
          </div>

          {/* Nome Movimento */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Nome Movimento
            </label>
            <input
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Es. Just Eat o Just Eat - 15"
              className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3.5 py-3 text-base text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
            />
            {parsedQuick && parsedQuick.amountCents !== null && (
              <p className="mt-1 text-xs text-[#52c4a8]">
                Riconosciuto al volo: <strong>{parsedQuick.name}</strong> ·{' '}
                <strong>{formatCurrencyCents(parsedQuick.amountCents)}</strong>
              </p>
            )}
            {!manualOverride && matchedMacro && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" />
                Regola automatica ({autoMatchedRule?.pattern}):{' '}
                <strong>
                  {matchedMacro.name}
                  {matchedSub ? ` / ${matchedSub.name}` : ''}
                </strong>
              </p>
            )}
          </div>

          {/* Importo + Data */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Importo (€)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder={
                  parsedQuick?.amountCents
                    ? formatCurrencyCents(parsedQuick.amountCents)
                    : '0,00'
                }
                className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3.5 py-3 text-base text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Data
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-3 text-sm text-white focus:border-[#45b398] focus:outline-none"
              />
            </div>
          </div>

          {/* Categoria & Sottocategoria */}
          <div className="rounded-2xl border border-white/10 bg-[#0d1311]/70 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                Categoria{' '}
                {manualOverride && autoMatchedRule ? (
                  <button
                    type="button"
                    onClick={() => setManualOverride(false)}
                    className="ml-1 text-[11px] text-[#52c4a8] underline"
                  >
                    Usa proposta regola
                  </button>
                ) : (
                  <span className="text-slate-500">(automatica o manuale)</span>
                )}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreatingCatMode(
                      creatingCatMode === 'macro' ? 'none' : 'macro',
                    )
                    setNewCatName('')
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-[11px] font-medium text-[#52c4a8] hover:bg-white/10"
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
                      setNewCatParentId(activeCategoryId ?? macros[0].id)
                      setNewCatName('')
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/10"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Sottocat.
                  </button>
                )}
              </div>
            </div>

            {creatingCatMode !== 'none' && (
              <div className="mb-3 space-y-2 rounded-xl border border-[#45b398]/30 bg-[#151e1b] p-2.5">
                <div className="text-[11px] font-medium text-[#52c4a8]">
                  {creatingCatMode === 'macro'
                    ? `Nuova macrocategoria (${effectiveType === 'expense' ? 'Uscite' : 'Entrate'})`
                    : 'Nuova sottocategoria al volo'}
                </div>
                {creatingCatMode === 'sub' && (
                  <select
                    value={newCatParentId || activeCategoryId || macros[0]?.id || ''}
                    onChange={(e) => setNewCatParentId(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#0d1311] px-2.5 py-2 text-xs text-white"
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
                    className="flex-1 rounded-lg border border-white/10 bg-[#0d1311] px-2.5 py-2 text-xs text-white focus:border-[#45b398] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCreateCategoryInline}
                    className="rounded-lg bg-[#45b398] px-3 py-2 text-xs font-semibold text-[#071612]"
                  >
                    Crea
                  </button>
                </div>
                {creatingCatMode === 'macro' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {CATEGORY_COLOR_PALETTE.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewCatColor(c)}
                        style={{ backgroundColor: c }}
                        className={`h-5 w-5 rounded-full transition-transform ${
                          newCatColor === c
                            ? 'scale-110 ring-2 ring-white'
                            : 'opacity-70'
                        }`}
                        aria-label={`Colore ${c}`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Chip macrocategorie */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setCategoryId(null)
                  setSubcategoryId(null)
                  setManualOverride(true)
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeCategoryId === null
                    ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50'
                    : 'bg-white/5 text-slate-400 hover:bg-white/10'
                }`}
              >
                Da categorizzare
              </button>

              {macros.map((m) => {
                const selected = activeCategoryId === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setCategoryId(m.id)
                      setSubcategoryId(null)
                      setManualOverride(true)
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'bg-white/15 text-white ring-1 ring-white/40'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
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

            {/* Sottocategorie della macro selezionata */}
            {selectedMacroSubs.length > 0 && (
              <div className="mt-2.5 border-t border-white/10 pt-2.5">
                <div className="mb-1.5 text-[11px] text-slate-400">
                  Sottocategoria (opzionale):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedMacroSubs.map((sub) => {
                    const selected = activeSubcategoryId === sub.id
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setCategoryId(activeCategoryId)
                          setSubcategoryId(selected ? null : sub.id)
                          setManualOverride(true)
                        }}
                        className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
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
          </div>

          {/* Nota opzionale */}
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Nota (opzionale)"
            className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
          />

          {/* Opzione rapida spesa divisa / rimborso */}
          {effectiveType === 'expense' && (
            <div className="rounded-2xl border border-white/10 bg-[#0d1311]/70 p-2.5">
              <button
                type="button"
                onClick={() => setShowSplitBox((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-slate-300"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Scissors className="h-3.5 w-3.5 text-[#52c4a8]" />
                  Qualcuno ti ridà una parte? (Dividi)
                </span>
                <span className="text-[11px] text-[#52c4a8]">
                  {showSplitBox ? 'Nascondi' : 'Apri'}
                </span>
              </button>

              {showSplitBox && (() => {
                const liveTotal =
                  (amountInput.trim()
                    ? parseItalianAmountToCents(amountInput)
                    : parsedQuick?.amountCents) ?? 0
                const liveReimb = reimbursedInput.trim()
                  ? (parseItalianAmountToCents(reimbursedInput) ?? 0)
                  : 0
                const net = Math.max(0, liveTotal - liveReimb)

                return (
                  <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">
                        Dividi alla pari:
                      </span>
                      {[2, 3, 4].map((people) => (
                        <button
                          key={people}
                          type="button"
                          disabled={liveTotal <= 0}
                          onClick={() => {
                            const myShare = Math.round(liveTotal / people)
                            const othersShare = liveTotal - myShare
                            setReimbursedInput(
                              (othersShare / 100).toFixed(2).replace('.', ','),
                            )
                          }}
                          className="rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40"
                        >
                          ÷ {people}
                        </button>
                      ))}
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

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={reimbursedInput}
                        onChange={(e) => setReimbursedInput(e.target.value)}
                        placeholder="Quota che ti ridanno (€)"
                        className="flex-1 rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white focus:border-[#45b398] focus:outline-none"
                      />
                      {liveTotal > 0 && (
                        <span className="shrink-0 text-[11px] text-slate-300 tabular-nums">
                          Tua quota:{' '}
                          <strong className="text-[#6bd9be]">
                            {formatCurrencyCents(net)}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>
                )
              })()}
            </div>
          )}

          {/* Bottoni Salva */}
          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-2xl bg-[#45b398] py-3.5 text-sm font-bold text-[#071612] shadow-lg transition hover:bg-[#52c4a8] disabled:opacity-50"
            >
              Salva e aggiungi un altro
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="w-full rounded-2xl border border-white/15 bg-white/5 py-3.5 text-sm font-semibold text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
            >
              Salva e chiudi
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
