import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Pencil,
  Plus,
  Power,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useVaultState } from '../db/appVault'
import { db } from '../db/database'
import {
  createRule,
  deleteRule,
  moveRulePriority,
  sortAllRulesBySpecificity,
  updateRule,
} from '../db/ruleService'
import type { FlowKind, Rule } from '../db/types'
import { useCategories } from '../hooks/useCategories'
import { useRules } from '../hooks/useRules'
import { doesRuleMatch } from '../utils/rulesEngine'

export function RulesManager() {
  const { rules } = useRules()
  const { macros, subsByParent, byId } = useCategories()

  const vaultState = useVaultState()
  const uncategorized = useMemo(
    () => vaultState.data.transactions.filter((t) => t.status === 'uncategorized'),
    [vaultState.data.transactions],
  )

  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState<'all' | FlowKind>('all')

  // Form creazione / modifica
  const [showNewForm, setShowNewForm] = useState(false)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [formKind, setFormKind] = useState<FlowKind>('expense')
  const [formPattern, setFormPattern] = useState('')
  const [formCatId, setFormCatId] = useState('')
  const [formSubId, setFormSubId] = useState<string | null>(null)
  const [applyRetroactive, setApplyRetroactive] = useState(true)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const macrosForKind = useMemo(
    () => macros.filter((m) => m.kind === formKind),
    [macros, formKind],
  )

  const subsForSelectedCat = useMemo(
    () => (formCatId ? (subsByParent.get(formCatId) ?? []) : []),
    [subsByParent, formCatId],
  )

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rules.filter((r) => {
      if (kindFilter !== 'all' && r.kind !== kindFilter) return false
      if (!q) return true
      const macro = byId.get(r.categoryId)?.name.toLowerCase() ?? ''
      const sub = r.subcategoryId
        ? (byId.get(r.subcategoryId)?.name.toLowerCase() ?? '')
        : ''
      return (
        r.pattern.toLowerCase().includes(q) ||
        macro.includes(q) ||
        sub.includes(q)
      )
    })
  }, [rules, kindFilter, search, byId])

  const previewMatchCount = useMemo(() => {
    const clean = formPattern.trim()
    if (!clean || !uncategorized) return 0
    return uncategorized.filter(
      (tx) =>
        tx.type === formKind &&
        doesRuleMatch(`${tx.customName} ${tx.originalDescription}`, clean),
    ).length
  }, [formPattern, formKind, uncategorized])

  const openNewForm = () => {
    setEditingRuleId(null)
    setFormKind('expense')
    const firstExpense = macros.find((m) => m.kind === 'expense')
    setFormCatId(firstExpense?.id ?? '')
    setFormSubId(null)
    setFormPattern('')
    setApplyRetroactive(true)
    setError(null)
    setShowNewForm(true)
  }

  const openEditForm = (rule: Rule) => {
    setEditingRuleId(rule.id)
    setFormKind(rule.kind)
    setFormPattern(rule.pattern)
    setFormCatId(rule.categoryId)
    setFormSubId(rule.subcategoryId)
    setError(null)
    setShowNewForm(true)
  }

  const handleKindChange = (nextKind: FlowKind) => {
    setFormKind(nextKind)
    const first = macros.find((m) => m.kind === nextKind)
    setFormCatId(first?.id ?? '')
    setFormSubId(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!formPattern.trim()) {
      setError('Inserisci il testo da cercare')
      return
    }
    if (!formCatId) {
      setError('Seleziona una categoria')
      return
    }

    try {
      if (editingRuleId) {
        await updateRule(db, editingRuleId, {
          pattern: formPattern,
          kind: formKind,
          categoryId: formCatId,
          subcategoryId: formSubId,
        })
        setFeedback('Regola aggiornata')
      } else {
        const { appliedCount } = await createRule(db, {
          pattern: formPattern,
          kind: formKind,
          categoryId: formCatId,
          subcategoryId: formSubId,
          applyToPastUncategorized: applyRetroactive,
        })
        setFeedback(
          appliedCount > 0
            ? `Regola creata! Sistemati ${appliedCount} movimenti in "Da categorizzare".`
            : 'Regola creata',
        )
      }
      setShowNewForm(false)
      setEditingRuleId(null)
      setTimeout(() => setFeedback(null), 3200)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore nel salvataggio')
    }
  }

  const isSearchingOrFiltered = search.trim() !== '' || kindFilter !== 'all'

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={openNewForm}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#45b398] px-3.5 py-2 text-xs font-bold text-[#071612] hover:bg-[#52c4a8]"
        >
          <Plus className="h-4 w-4" />
          Nuova regola
        </button>

        <button
          type="button"
          onClick={async () => {
            await sortAllRulesBySpecificity(db)
            setFeedback('Regole riordinate per specificità')
            setTimeout(() => setFeedback(null), 2200)
          }}
          className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-300 hover:bg-white/10"
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
          Ordina per specificità
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
          <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{feedback}</span>
        </div>
      )}

      {showNewForm && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-3 rounded-2xl border border-[#45b398]/40 bg-[#151e1b] p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              {editingRuleId ? 'Modifica regola' : 'Nuova regola automatica'}
            </h3>
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Chiudi
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#0d1311] p-1">
            <button
              type="button"
              onClick={() => handleKindChange('expense')}
              className={`rounded-lg py-2 text-xs font-semibold ${
                formKind === 'expense'
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'text-slate-400'
              }`}
            >
              Uscita
            </button>
            <button
              type="button"
              onClick={() => handleKindChange('income')}
              className={`rounded-lg py-2 text-xs font-semibold ${
                formKind === 'income'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400'
              }`}
            >
              Entrata
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-300">
              Se la descrizione contiene:
            </label>
            <input
              type="text"
              value={formPattern}
              onChange={(e) => setFormPattern(e.target.value)}
              placeholder="Es. netflix, amazon prime, esselunga"
              className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2.5 text-sm text-white focus:border-[#45b398] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Macrocategoria
              </label>
              <select
                value={formCatId}
                onChange={(e) => {
                  setFormCatId(e.target.value)
                  setFormSubId(null)
                }}
                className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2.5 text-sm text-white"
              >
                {macrosForKind.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Sottocategoria
              </label>
              <select
                value={formSubId ?? ''}
                onChange={(e) => setFormSubId(e.target.value || null)}
                className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2.5 text-sm text-white"
              >
                <option value="">(Nessuna)</option>
                {subsForSelectedCat.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!editingRuleId && (
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={applyRetroactive}
                onChange={(e) => setApplyRetroactive(e.target.checked)}
                className="h-4 w-4 accent-[#45b398]"
              />
              <span>
                Applica subito ai movimenti in &ldquo;Da categorizzare&rdquo;
                {previewMatchCount > 0 && (
                  <strong className="ml-1 text-[#6bd9be]">
                    ({previewMatchCount} combaciano)
                  </strong>
                )}
              </span>
            </label>
          )}

          <button
            type="submit"
            className="w-full rounded-xl bg-[#45b398] py-2.5 text-sm font-bold text-[#071612]"
          >
            {editingRuleId ? 'Salva modifiche' : 'Salva regola'}
          </button>
        </form>
      )}

      {/* Ricerca e filtro tipo */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cerca regola o categoria..."
            className="w-full rounded-xl border border-white/10 bg-[#151e1b] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between text-xs">
          <div className="flex gap-1.5">
            {(['all', 'expense', 'income'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`rounded-full px-3 py-1 font-medium ${
                  kindFilter === k
                    ? 'bg-[#45b398]/20 text-[#7de4ca]'
                    : 'bg-white/5 text-slate-400'
                }`}
              >
                {k === 'all' ? 'Tutte' : k === 'expense' ? 'Uscite' : 'Entrate'}
              </button>
            ))}
          </div>
          <span className="text-slate-500">
            {filteredRules.length} regol{filteredRules.length === 1 ? 'a' : 'e'}
          </span>
        </div>
      </div>

      {isSearchingOrFiltered && (
        <p className="text-[11px] text-slate-500">
          Per cambiare l&rsquo;ordine di priorità con le frecce, togli il filtro di
          ricerca.
        </p>
      )}

      {/* Elenco regole */}
      <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-[#151e1b]">
        {filteredRules.map((rule, idx) => {
          const macro = byId.get(rule.categoryId)
          const sub = rule.subcategoryId ? byId.get(rule.subcategoryId) : null

          return (
            <div
              key={rule.id}
              className={`flex items-center justify-between gap-2 px-3.5 py-3 ${
                rule.enabled ? '' : 'opacity-50'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono text-slate-500">
                    #{rule.priority + 1}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      rule.kind === 'expense'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {rule.kind === 'expense' ? 'Uscita' : 'Entrata'}
                  </span>
                  <span className="truncate text-sm font-semibold text-white">
                    &ldquo;{rule.pattern}&rdquo;
                  </span>
                </div>

                <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: macro?.color ?? '#64748B' }}
                  />
                  <span className="truncate">
                    {macro?.name ?? 'Categoria rimossa'}
                    {sub ? ` / ${sub.name}` : ''}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                {!isSearchingOrFiltered && (
                  <>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void moveRulePriority(db, rule.id, 'up')}
                      title="Aumenta priorità"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === filteredRules.length - 1}
                      onClick={() => void moveRulePriority(db, rule.id, 'down')}
                      title="Abbassa priorità"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 disabled:opacity-25"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() =>
                    void updateRule(db, rule.id, { enabled: !rule.enabled })
                  }
                  title={rule.enabled ? 'Disattiva' : 'Attiva'}
                  className={`rounded-lg p-1.5 hover:bg-white/10 ${
                    rule.enabled ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => openEditForm(rule)}
                  title="Modifica"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Eliminare la regola "${rule.pattern}"?`,
                      )
                    ) {
                      void deleteRule(db, rule.id)
                    }
                  }}
                  title="Elimina"
                  className="rounded-lg p-1.5 text-rose-400/80 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
