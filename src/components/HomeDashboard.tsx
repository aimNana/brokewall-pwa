import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Lock,
  Moon,
  PiggyBank,
  Scissors,
  ShieldAlert,
  Sun,
  Upload,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { computeSavingsBalanceCents } from '../db/savingsService'
import type { Category, ChartType, SavingsEntry, Transaction } from '../db/types'
import {
  expandTransactionAllocations,
  formatItalianPercent,
  NO_SUBCATEGORY_BUCKET_ID,
  summarizePeriod,
  UNCATEGORIZED_BUCKET_ID,
} from '../utils/aggregations'
import { formatCurrencyCents } from '../utils/format'
import { getPeriodRange, type PeriodState } from '../utils/periods'
import { detectReimbursementSuggestions } from '../utils/reimbursementDetector'
import { detectTransferPairs } from '../utils/transferDetector'
import { CategoryDistributionChart } from './CategoryDistributionChart'
import { MovementsList } from './MovementsList'
import { PeriodSelector } from './PeriodSelector'
import { ReimbursementModal } from './ReimbursementModal'
import { SavingsModal } from './SavingsModal'
import { TransferPairsModal } from './TransferPairsModal'

interface HomeDashboardProps {
  transactions: Transaction[]
  savingsEntries: SavingsEntry[]
  categoriesById: Map<string, Category>
  globalUncategorizedCount: number
  periodState: PeriodState
  onChangePeriod: (next: PeriodState) => void
  chartType: ChartType
  onToggleChartType: (next: ChartType) => void
  onOpenUncategorized: () => void
  onOpenAllMovements: () => void
  onOpenImport: () => void
  isEncrypted?: boolean
  onLockApp?: () => void
  showBackupReminder?: boolean
  onOpenBackup?: () => void
  onSnoozeBackupReminder?: () => void
  isLightTheme?: boolean
  onToggleTheme?: () => void
}

export function HomeDashboard({
  transactions,
  savingsEntries,
  categoriesById,
  globalUncategorizedCount,
  periodState,
  onChangePeriod,
  chartType,
  onToggleChartType,
  onOpenUncategorized,
  onOpenAllMovements,
  onOpenImport,
  isEncrypted,
  onLockApp,
  showBackupReminder,
  onOpenBackup,
  onSnoozeBackupReminder,
  isLightTheme,
  onToggleTheme,
}: HomeDashboardProps) {
  const [drillMacroId, setDrillMacroId] = useState<string | null>(null)
  const [drillSubId, setDrillSubId] = useState<string | null>(null)
  const [transfersModalOpen, setTransfersModalOpen] = useState(false)
  const [reimburseModalOpen, setReimburseModalOpen] = useState(false)
  const [savingsModalOpen, setSavingsModalOpen] = useState(false)

  const savingsBalanceCents = useMemo(
    () => computeSavingsBalanceCents(savingsEntries),
    [savingsEntries],
  )

  const range = useMemo(() => getPeriodRange(periodState), [periodState])

  const transferPairs = useMemo(
    () => detectTransferPairs(transactions),
    [transactions],
  )
  const reimbursementSuggestions = useMemo(
    () => detectReimbursementSuggestions(transactions),
    [transactions],
  )

  const summary = useMemo(
    () => summarizePeriod(transactions, categoriesById, range),
    [transactions, categoriesById, range],
  )

  // Se cambia periodo e la macro selezionata non ha più dati, resetta il drill-down
  useEffect(() => {
    if (
      drillMacroId &&
      !summary.expenseByCategory.some((c) => c.id === drillMacroId)
    ) {
      setDrillMacroId(null)
      setDrillSubId(null)
    }
  }, [summary.expenseByCategory, drillMacroId])

  const activeMacro = useMemo(
    () => summary.expenseByCategory.find((c) => c.id === drillMacroId) ?? null,
    [summary.expenseByCategory, drillMacroId],
  )

  const activeSub = useMemo(() => {
    if (!activeMacro || !drillSubId) return null
    return activeMacro.subcategories.find((s) => s.id === drillSubId) ?? null
  }, [activeMacro, drillSubId])

  const drilledMovements = useMemo(() => {
    if (!activeMacro) return []
    return summary.transactionsInPeriod.filter((tx) => {
      if (tx.type !== 'expense') return false
      const allocs = expandTransactionAllocations(tx)
      return allocs.some((a) => {
        if (activeMacro.id === UNCATEGORIZED_BUCKET_ID) {
          return !a.categoryId || !categoriesById.has(a.categoryId)
        }
        if (a.categoryId !== activeMacro.id) return false
        if (!drillSubId) return true
        if (drillSubId === NO_SUBCATEGORY_BUCKET_ID) {
          return !a.subcategoryId || !categoriesById.has(a.subcategoryId)
        }
        return a.subcategoryId === drillSubId
      })
    })
  }, [summary.transactionsInPeriod, activeMacro, drillSubId, categoriesById])

  const handleSelectMacro = (id: string) => {
    if (id === UNCATEGORIZED_BUCKET_ID) {
      onOpenUncategorized()
      return
    }
    setDrillMacroId(id)
    setDrillSubId(null)
  }

  // Palette sfumature leggere per sottocategorie nel grafico drill-down
  const chartItems = useMemo(() => {
    if (!activeMacro) {
      return summary.expenseByCategory.map((c) => ({
        id: c.id,
        name: c.name,
        color: c.color,
        amountCents: c.amountCents,
        percentage: c.percentage,
      }))
    }
    const baseColor = activeMacro.color
    return activeMacro.subcategories.map((s, idx) => ({
      id: s.id,
      name: s.name,
      color: idx === 0 ? baseColor : `${baseColor}${Math.max(45, 90 - idx * 14).toString(16)}`,
      amountCents: s.amountCents,
      percentage: s.percentageOfMacro,
    }))
  }, [activeMacro, summary.expenseByCategory])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-white">
            BrokeWall
          </h1>
          <p className="text-[11px] font-medium text-[#6bd9be]">
            Another BROKE in the WALLet
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={isLightTheme ? 'Passa a tema scuro' : 'Passa a tema chiaro'}
              aria-label={isLightTheme ? 'Passa a tema scuro' : 'Passa a tema chiaro'}
              className="rounded-xl border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10"
            >
              {isLightTheme ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>
          )}
          {isEncrypted && onLockApp && (
            <button
              type="button"
              onClick={onLockApp}
              title="Blocca app"
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <Lock className="h-3.5 w-3.5 text-[#52c4a8]" />
              Blocca
            </button>
          )}
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#45b398]/35 bg-[#45b398]/15 px-3 py-1.5 text-xs font-semibold text-[#7de4ca] transition hover:bg-[#45b398]/25"
          >
            <Upload className="h-3.5 w-3.5" />
            Importa file
          </button>
        </div>
      </div>

      <PeriodSelector value={periodState} onChange={onChangePeriod} />

      {/* Avvisi urgenti da sistemare (solo quando c'è qualcosa da fare) */}
      {globalUncategorizedCount > 0 && (
        <button
          type="button"
          onClick={onOpenUncategorized}
          className="flex w-full items-center justify-between rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-left transition hover:bg-amber-500/15"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-300" />
            <span className="text-xs font-semibold text-amber-200">
              Da categorizzare ({globalUncategorizedCount})
            </span>
          </div>
          <span className="rounded-full bg-[#ef745c] px-2.5 py-0.5 text-xs font-bold text-white">
            {globalUncategorizedCount}
          </span>
        </button>
      )}

      {transferPairs.length > 0 && (
        <button
          type="button"
          onClick={() => setTransfersModalOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-left transition hover:bg-sky-500/15"
        >
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight className="h-4 w-4 shrink-0 text-sky-300" />
            <span className="text-xs font-semibold text-sky-100">
              {transferPairs.length === 1
                ? '1 possibile trasferimento da verificare'
                : `${transferPairs.length} possibili trasferimenti da verificare`}
            </span>
          </div>
          <span className="rounded-full bg-sky-400 px-2 py-0.5 text-[11px] font-bold text-slate-950">
            Verifica
          </span>
        </button>
      )}

      {reimbursementSuggestions.length > 0 && (
        <button
          type="button"
          onClick={() => setReimburseModalOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl border border-[#45b398]/35 bg-[#45b398]/10 px-4 py-2.5 text-left transition hover:bg-[#45b398]/15"
        >
          <div className="flex items-center gap-2.5">
            <Scissors className="h-4 w-4 shrink-0 text-[#52c4a8]" />
            <span className="text-xs font-semibold text-[#7de4ca]">
              {reimbursementSuggestions.length === 1
                ? '1 possibile rimborso di spesa divisa'
                : `${reimbursementSuggestions.length} possibili rimborsi di spese divise`}
            </span>
          </div>
          <span className="rounded-full bg-[#45b398] px-2 py-0.5 text-[11px] font-bold text-[#071612]">
            Verifica
          </span>
        </button>
      )}

      {/* Hero card: quanto è stato speso subito in primo piano */}
      <section className="hero-spent-card rounded-3xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
            Hai speso · {range.label}
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-300">
            {summary.transactionsInPeriod.filter((t) => t.type === 'expense').length}{' '}
            uscite
          </span>
        </div>

        <div className="mt-1.5 text-4xl font-extrabold tracking-tight text-white tabular-nums">
          {formatCurrencyCents(summary.totalExpenseCents)}
        </div>

        <div className="hero-spent-divider mt-4 grid grid-cols-3 gap-2 pt-3">
          <div>
            <div className="text-[11px] font-medium text-slate-400">
              Entrate
            </div>
            <div className="mt-0.5 text-sm font-bold text-emerald-300 tabular-nums sm:text-base">
              {formatCurrencyCents(summary.totalIncomeCents)}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium text-slate-400">Saldo</div>
            <div
              className={`mt-0.5 text-sm font-bold tabular-nums sm:text-base ${
                summary.balanceCents >= 0 ? 'text-white' : 'text-rose-300'
              }`}
            >
              {formatCurrencyCents(summary.balanceCents, { showPlus: true })}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium text-slate-400">
              Risparmio
            </div>
            <div
              className={`mt-0.5 text-sm font-bold tabular-nums sm:text-base ${
                summary.savingsPercent === null
                  ? 'text-slate-500'
                  : summary.savingsPercent >= 0
                    ? 'text-emerald-300'
                    : 'text-rose-300'
              }`}
            >
              {summary.savingsPercent !== null
                ? `${summary.savingsPercent}%`
                : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Conto Risparmi separato, compatto e sempre a portata di mano */}
      <button
        type="button"
        onClick={() => setSavingsModalOpen(true)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#151e1b] px-4 py-2.5 text-left transition hover:border-[#45b398]/40 hover:bg-[#192420]"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#45b398]/15 text-[#6bd9be]">
            <PiggyBank className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white">Conto Risparmi</div>
            <div className="truncate text-[11px] text-slate-400">
              {savingsEntries.length === 0
                ? 'Tocca per inserire il saldo'
                : 'Conto separato · Tocca per aggiornare'}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-sm font-bold text-[#6bd9be] tabular-nums">
            {formatCurrencyCents(savingsBalanceCents)}
          </span>
          <ChevronRight className="h-4 w-4 text-slate-500" />
        </div>
      </button>

      {/* Promemoria mensile backup sotto alla Hero Card */}
      {showBackupReminder && onOpenBackup && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
          <div className="flex min-w-0 items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-sky-300" />
            <span className="truncate">
              Promemoria mensile: fai un backup dei tuoi dati
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenBackup}
              className="rounded-lg bg-sky-400 px-2.5 py-1 font-bold text-slate-950"
            >
              Backup
            </button>
            {onSnoozeBackupReminder && (
              <button
                type="button"
                onClick={onSnoozeBackupReminder}
                className="rounded-lg bg-white/10 px-2 py-1 text-slate-200"
              >
                Dopo
              </button>
            )}
          </div>
        </div>
      )}

      {/* Breadcrumb drill-down se dentro una macrocategoria */}
      {activeMacro && (
        <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#151e1b] px-3.5 py-2.5">
          <button
            type="button"
            onClick={() => {
              if (drillSubId) {
                setDrillSubId(null)
              } else {
                setDrillMacroId(null)
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52c4a8]"
          >
            <ArrowLeft className="h-4 w-4" />
            {drillSubId ? activeMacro.name : 'Tutte le categorie'}
          </button>

          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: activeMacro.color }}
            />
            <span>
              {activeSub ? activeSub.name : activeMacro.name}
            </span>
          </div>
        </div>
      )}

      {/* Card unificata: Grafico principale + Lista categorie / sottocategorie */}
      {!drillSubId && (
        <CategoryDistributionChart
          title={
            activeMacro
              ? `Sottocategorie · ${activeMacro.name}`
              : 'Spese per macrocategoria'
          }
          centerLabel={activeMacro ? activeMacro.name : 'Totale uscite'}
          totalCents={
            activeMacro ? activeMacro.amountCents : summary.totalExpenseCents
          }
          items={chartItems}
          chartType={chartType}
          onToggleChartType={onToggleChartType}
          onSelectItem={(id) => {
            if (!activeMacro) {
              handleSelectMacro(id)
            } else {
              setDrillSubId(id)
            }
          }}
          footer={
            !activeMacro && summary.expenseByCategory.length > 0 ? (
              <div className="divide-y divide-white/5">
                {summary.expenseByCategory.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleSelectMacro(cat.id)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left transition hover:bg-white/5 rounded-xl px-1"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full"
                            style={{ backgroundColor: cat.color }}
                          />
                          <span className="truncate text-[15px] font-semibold text-white">
                            {cat.name}
                          </span>
                          <span className="text-xs text-slate-500">
                            ({cat.transactionCount})
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-right">
                          <span className="text-[15px] font-extrabold text-white tabular-nums">
                            {formatCurrencyCents(cat.amountCents)}
                          </span>
                          <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-xs font-semibold text-slate-300 tabular-nums">
                            {formatItalianPercent(cat.percentage)}
                          </span>
                        </div>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-white/5">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(2, Math.min(100, cat.percentage))}%`,
                            backgroundColor: cat.color,
                          }}
                        />
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  </button>
                ))}
              </div>
            ) : activeMacro && !activeSub && activeMacro.subcategories.length > 0 ? (
              <div className="divide-y divide-white/5">
                {activeMacro.subcategories.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setDrillSubId(sub.id)}
                    className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition hover:bg-white/5 rounded-xl px-1"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: activeMacro.color }}
                          />
                          <span className="truncate text-sm font-medium text-white">
                            {sub.name}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            ({sub.transactionCount})
                          </span>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="text-sm font-bold text-white tabular-nums">
                            {formatCurrencyCents(sub.amountCents)}
                          </span>
                          <span className="ml-2 text-xs text-slate-400 tabular-nums">
                            {formatItalianPercent(sub.percentageOfMacro)}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(2, Math.min(100, sub.percentageOfMacro))}%`,
                            backgroundColor: activeMacro.color,
                          }}
                        />
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  </button>
                ))}
              </div>
            ) : undefined
          }
        />
      )}

      {/* Livello 2 (o movimenti della macrocategoria se dentro macro): singoli movimenti */}
      {activeMacro && (
        <section className="space-y-2">
          <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Movimenti · {activeSub ? activeSub.name : activeMacro.name} (
            {drilledMovements.length})
          </h3>
          <MovementsList
            transactions={drilledMovements}
            categoriesById={categoriesById}
          />
        </section>
      )}

      {/* Ultimi movimenti del periodo (solo al livello principale Home) */}
      {!activeMacro && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold text-slate-200">
              Ultimi movimenti del periodo
            </h2>
            {summary.transactionsInPeriod.length > 0 && (
              <button
                type="button"
                onClick={onOpenAllMovements}
                className="text-xs font-medium text-[#52c4a8]"
              >
                Vedi tutti
              </button>
            )}
          </div>
          <MovementsList
            transactions={summary.transactionsInPeriod.slice(0, 8)}
            categoriesById={categoriesById}
            emptyText={`Nessun movimento in "${range.label}". Tocca + per aggiungerne uno.`}
          />
        </section>
      )}

      <TransferPairsModal
        isOpen={transfersModalOpen}
        pairs={transferPairs}
        onClose={() => setTransfersModalOpen(false)}
      />

      <ReimbursementModal
        isOpen={reimburseModalOpen}
        suggestions={reimbursementSuggestions}
        onClose={() => setReimburseModalOpen(false)}
      />

      <SavingsModal
        isOpen={savingsModalOpen}
        entries={savingsEntries}
        onClose={() => setSavingsModalOpen(false)}
      />
    </div>
  )
}
