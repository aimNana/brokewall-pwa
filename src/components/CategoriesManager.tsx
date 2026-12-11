import {
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  Palette,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import {
  countTransactionsUsingCategory,
  createMacroCategory,
  createSubcategory,
  deleteCategoryAndUncategorize,
  moveSubcategory,
  renameCategory,
  updateMacroColor,
} from '../db/categoryService'
import { db } from '../db/database'
import { CATEGORY_COLOR_PALETTE } from '../db/seed'
import type { Category, FlowKind } from '../db/types'
import { useCategories } from '../hooks/useCategories'

export function CategoriesManager() {
  const [kind, setKind] = useState<FlowKind>('expense')
  const { macros, subsByParent } = useCategories(kind)

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})
  const [newMacroName, setNewMacroName] = useState('')
  const [newMacroColor, setNewMacroColor] = useState<string>(CATEGORY_COLOR_PALETTE[0])

  const [addingSubTo, setAddingSubTo] = useState<string | null>(null)
  const [newSubName, setNewSubName] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')

  const [colorPickerFor, setColorPickerFor] = useState<string | null>(null)
  const [movingSub, setMovingSub] = useState<Category | null>(null)
  const [moveTargetId, setMoveTargetId] = useState<string>('')

  const [feedback, setFeedback] = useState<string | null>(null)

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const handleAddMacro = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newMacroName.trim()) return
    await createMacroCategory(db, {
      name: newMacroName,
      kind,
      color: newMacroColor,
    })
    setNewMacroName('')
    setFeedback('Macrocategoria aggiunta')
    setTimeout(() => setFeedback(null), 2000)
  }

  const handleAddSub = async (macroId: string) => {
    if (!newSubName.trim()) return
    await createSubcategory(db, { name: newSubName, parentId: macroId })
    setNewSubName('')
    setAddingSubTo(null)
    setExpandedIds((prev) => ({ ...prev, [macroId]: true }))
  }

  const handleSaveRename = async (id: string) => {
    if (!editingName.trim()) return
    await renameCategory(db, id, editingName)
    setEditingId(null)
    setEditingName('')
  }

  const handleDelete = async (cat: Category) => {
    const count = await countTransactionsUsingCategory(db, cat.id)
    const msg =
      count > 0
        ? `Eliminare "${cat.name}"? ${count} moviment${count === 1 ? 'o verrà spostato' : 'i verranno spostati'} in "Da categorizzare".`
        : `Eliminare "${cat.name}"?`

    if (!window.confirm(msg)) return
    const moved = await deleteCategoryAndUncategorize(db, cat.id)
    if (moved > 0) {
      setFeedback(`${moved} movimenti spostati in "Da categorizzare"`)
      setTimeout(() => setFeedback(null), 2600)
    }
  }

  const handleConfirmMove = async () => {
    if (!movingSub || !moveTargetId) return
    await moveSubcategory(db, movingSub.id, moveTargetId)
    setMovingSub(null)
    setMoveTargetId('')
    setFeedback('Sottocategoria spostata')
    setTimeout(() => setFeedback(null), 2000)
  }

  return (
    <div className="space-y-4">
      {/* Switch Uscite / Entrate */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#261a17] p-1 border border-white/10">
        <button
          type="button"
          onClick={() => setKind('expense')}
          className={`rounded-xl py-2.5 text-sm font-semibold transition ${
            kind === 'expense'
              ? 'bg-[#f59e0b]/20 text-[#fcd34d] ring-1 ring-[#f59e0b]/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Uscite
        </button>
        <button
          type="button"
          onClick={() => setKind('income')}
          className={`rounded-xl py-2.5 text-sm font-semibold transition ${
            kind === 'income'
              ? 'bg-[#f59e0b]/20 text-[#fcd34d] ring-1 ring-[#f59e0b]/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Entrate
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Crea nuova macrocategoria */}
      <form
        onSubmit={(e) => void handleAddMacro(e)}
        className="rounded-2xl border border-white/10 bg-[#261a17] p-3.5 space-y-3"
      >
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Nuova macrocategoria ({kind === 'expense' ? 'Uscite' : 'Entrate'})
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newMacroName}
            onChange={(e) => setNewMacroName(e.target.value)}
            placeholder="Es. Trasporti, Casa, Extra..."
            className="flex-1 rounded-xl border border-white/10 bg-[#1b1210] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#f59e0b] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-[#f59e0b] px-4 py-2.5 text-sm font-bold text-[#1b1210] hover:bg-[#fbbf24]"
          >
            <Plus className="h-4 w-4" />
            Crea
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400">Colore:</span>
          {CATEGORY_COLOR_PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setNewMacroColor(c)}
              style={{ backgroundColor: c }}
              className={`h-6 w-6 rounded-full transition-transform ${
                newMacroColor === c
                  ? 'scale-110 ring-2 ring-white'
                  : 'opacity-70 hover:opacity-100'
              }`}
              aria-label={`Seleziona colore ${c}`}
            />
          ))}
        </div>
      </form>

      {/* Modale inline sposta sottocategoria */}
      {movingSub && (
        <div className="rounded-2xl border border-[#f59e0b]/40 bg-[#31201b] p-3.5 space-y-2.5">
          <div className="text-xs font-semibold text-[#fcd34d]">
            Sposta &ldquo;{movingSub.name}&rdquo; in un&rsquo;altra macrocategoria:
          </div>
          <div className="flex gap-2">
            <select
              value={moveTargetId}
              onChange={(e) => setMoveTargetId(e.target.value)}
              className="flex-1 rounded-xl border border-white/10 bg-[#1b1210] px-3 py-2 text-sm text-white"
            >
              {macros
                .filter((m) => m.id !== movingSub.parentId)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
            <button
              type="button"
              onClick={() => void handleConfirmMove()}
              className="rounded-xl bg-[#f59e0b] px-3 py-2 text-xs font-bold text-[#1b1210]"
            >
              Sposta
            </button>
            <button
              type="button"
              onClick={() => setMovingSub(null)}
              className="rounded-xl bg-white/10 px-3 py-2 text-xs text-slate-300"
            >
              Annulla
            </button>
          </div>
        </div>
      )}

      {/* Elenco macrocategorie */}
      <div className="space-y-2.5">
        {macros.map((macro) => {
          const subs = subsByParent.get(macro.id) ?? []
          const expanded = expandedIds[macro.id] ?? true

          return (
            <div
              key={macro.id}
              className="overflow-hidden rounded-2xl border border-white/10 bg-[#261a17]"
            >
              <div className="flex items-center justify-between gap-2 p-3.5">
                <button
                  type="button"
                  onClick={() => toggleExpand(macro.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  {expanded ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded-full"
                    style={{ backgroundColor: macro.color }}
                  />
                  {editingId === macro.id ? (
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveRename(macro.id)
                      }}
                      autoFocus
                      className="w-full rounded-lg border border-[#f59e0b] bg-[#1b1210] px-2 py-1 text-sm text-white focus:outline-none"
                    />
                  ) : (
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">
                        {macro.name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {subs.length} sottocategori{subs.length === 1 ? 'a' : 'e'}
                      </div>
                    </div>
                  )}
                </button>

                <div className="flex items-center gap-1">
                  {editingId === macro.id ? (
                    <button
                      type="button"
                      onClick={() => void handleSaveRename(macro.id)}
                      className="rounded-lg bg-[#f59e0b] px-2.5 py-1 text-xs font-bold text-[#1b1210]"
                    >
                      OK
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingSubTo(
                            addingSubTo === macro.id ? null : macro.id,
                          )
                          setNewSubName('')
                        }}
                        title="Aggiungi sottocategoria"
                        className="rounded-lg p-2 text-slate-300 hover:bg-white/10"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setColorPickerFor(
                            colorPickerFor === macro.id ? null : macro.id,
                          )
                        }
                        title="Cambia colore"
                        className="rounded-lg p-2 text-slate-300 hover:bg-white/10"
                      >
                        <Palette className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(macro.id)
                          setEditingName(macro.name)
                        }}
                        title="Rinomina"
                        className="rounded-lg p-2 text-slate-300 hover:bg-white/10"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(macro)}
                        title="Elimina"
                        className="rounded-lg p-2 text-rose-400 hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {colorPickerFor === macro.id && (
                <div className="flex flex-wrap items-center gap-2 border-t border-white/10 bg-[#1b1210]/60 px-3.5 py-2.5">
                  {CATEGORY_COLOR_PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        void updateMacroColor(db, macro.id, c)
                        setColorPickerFor(null)
                      }}
                      style={{ backgroundColor: c }}
                      className={`h-6 w-6 rounded-full ${
                        macro.color === c ? 'ring-2 ring-white' : 'opacity-80'
                      }`}
                      aria-label={`Imposta colore ${c}`}
                    />
                  ))}
                </div>
              )}

              {addingSubTo === macro.id && (
                <div className="flex gap-2 border-t border-white/10 bg-[#1b1210]/60 px-3.5 py-2.5">
                  <input
                    type="text"
                    value={newSubName}
                    onChange={(e) => setNewSubName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleAddSub(macro.id)
                    }}
                    placeholder={`Nuova sottocategoria in ${macro.name}...`}
                    autoFocus
                    className="flex-1 rounded-xl border border-white/10 bg-[#1b1210] px-3 py-2 text-xs text-white focus:border-[#f59e0b] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddSub(macro.id)}
                    className="rounded-xl bg-[#f59e0b] px-3 py-2 text-xs font-bold text-[#1b1210]"
                  >
                    Aggiungi
                  </button>
                </div>
              )}

              {expanded && subs.length > 0 && (
                <div className="divide-y divide-white/5 border-t border-white/10 bg-[#1b1210]/40">
                  {subs.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between gap-2 py-2.5 pl-10 pr-3.5"
                    >
                      {editingId === sub.id ? (
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSaveRename(sub.id)
                          }}
                          autoFocus
                          className="flex-1 rounded-lg border border-[#f59e0b] bg-[#1b1210] px-2 py-1 text-xs text-white focus:outline-none"
                        />
                      ) : (
                        <span className="truncate text-sm text-slate-200">
                          {sub.name}
                        </span>
                      )}

                      <div className="flex items-center gap-1">
                        {editingId === sub.id ? (
                          <button
                            type="button"
                            onClick={() => void handleSaveRename(sub.id)}
                            className="rounded-lg bg-[#f59e0b] px-2.5 py-1 text-xs font-bold text-[#1b1210]"
                          >
                            OK
                          </button>
                        ) : (
                          <>
                            {macros.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const firstOther = macros.find(
                                    (m) => m.id !== sub.parentId,
                                  )
                                  setMovingSub(sub)
                                  setMoveTargetId(firstOther?.id ?? '')
                                }}
                                title="Sposta in altra macrocategoria"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-slate-200"
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(sub.id)
                                setEditingName(sub.name)
                              }}
                              title="Rinomina"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-slate-200"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(sub)}
                              title="Elimina"
                              className="rounded-lg p-1.5 text-rose-400/80 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
