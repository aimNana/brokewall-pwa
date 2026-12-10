import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Lock,
  ShieldAlert,
  Upload,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Category, ChartType, Transaction } from '../db/types'
import {
  expandTransactionAllocations,
  formatItalianPercent,
  NO_SUBCATEGORY_BUCKET_ID,
  summarizePeriod,
  UNCATEGORIZED_BUCKET_ID,
} from '../utils/aggregations'
import { formatCurrencyCents } from '../utils/format'
import { getPeriodRange, type PeriodState } from '../utils/periods'
import { detectTransferPairs } from '../utils/transferDetector'
import { CategoryDistributionChart } from './CategoryDistributionChart'
import { MovementsList } from './MovementsList'
import { PeriodSelector } from './PeriodSelector'
import { TransferPairsModal } from './TransferPairsModal'

interface HomeDashboardProps {
  transactions: Transaction[]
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
}

export function HomeDashboard({
  transactions,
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
}: HomeDashboardProps) {
  const [drillMacroId, setDrillMacroId] = useState<string | null>(null)
  const [drillSubId, setDrillSubId] = useState<string | null>(null)
  const [transfersModalOpen, setTransfersModalOpen] = useState(false)

  const range = useMemo(() => getPeriodRange(periodState), [periodState])

  const transferPairs = useMemo(
    () => detectTransferPairs(transactions),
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
        <h1 className="text-xl font-bold tracking-tight text-white">
          Riepilogo
        </h1>
        <div className="flex items-center gap-2">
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

      {showBackupReminder && onOpenBackup && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
          <div className="flex items-center gap-2 min-w-0">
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

      <PeriodSelector value={periodState} onChange={onChangePeriod} />

      {/* Contatore Da categorizzare sempre visibile nella Home */}
      <button
        type="button"
        onClick={onOpenUncategorized}
        className={`flex w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-left transition ${
          globalUncategorizedCount > 0
            ? 'border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/15'
            : 'border-white/10 bg-[#151e1b] hover:bg-white/5'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <AlertCircle
            className={`h-4 w-4 shrink-0 ${
              globalUncategorizedCount > 0
                ? 'text-amber-300'
                : 'text-emerald-400'
            }`}
          />
          <span
            className={`text-xs font-semibold ${
              globalUncategorizedCount > 0
                ? 'text-amber-200'
                : 'text-slate-300'
            }`}
          >
            {globalUncategorizedCount > 0
              ? `Da categorizzare (${globalUncategorizedCount})`
              : 'Tutti i movimenti sono categorizzati'}
          </span>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
            globalUncategorizedCount > 0
              ? 'bg-[#ef745c] text-white'
              : 'bg-emerald-500/15 text-emerald-300'
          }`}
        >
          {globalUncategorizedCount}
        </span>
      </button>

      {/* Rilevatore coppie trasferimenti Conto <-> Prepagata */}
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
                ? '1 possibile trasferimento tra conti'
                : `${transferPairs.length} possibili trasferimenti tra conti`}
            </span>
          </div>
          <span className="rounded-full bg-sky-400 px-2 py-0.5 text-[11px] font-bold text-slate-950">
            Verifica
          </span>
        </button>
      )}

      {/* Numeri chiave in grande in alto */}
      <section className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-3">
          <div className="text-[11px] font-medium text-slate-400">Uscite</div>
          <div className="mt-1 text-base font-bold text-rose-300 tabular-nums sm:text-lg">
            {formatCurrencyCents(summary.totalExpenseCents)}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-3">
          <div className="text-[11px] font-medium text-slate-400">Entrate</div>
          <div className="mt-1 text-base font-bold text-emerald-300 tabular-nums sm:text-lg">
            {formatCurrencyCents(summary.totalIncomeCents)}
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-3">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-slate-400">
              Saldo
            </span>
            {summary.savingsPercent !== null && (
              <span
                className={`rounded px-1 py-0.5 text-[10px] font-bold tabular-nums ${
                  summary.savingsPercent >= 0
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {summary.savingsPercent}%
              </span>
            )}
          </div>
          <div
            className={`mt-1 text-base font-bold tabular-nums sm:text-lg ${
              summary.balanceCents >= 0 ? 'text-white' : 'text-rose-300'
            }`}
          >
            {formatCurrencyCents(summary.balanceCents, { showPlus: true })}
          </div>
        </div>
      </section>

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

      {/* Unico grafico principale (si adatta al livello di drill-down fino alle sottocategorie) */}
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
        />
      )}

      {/* Livello 0: lista macrocategorie ordinate per spesa decrescente (importo + %) */}
      {!activeMacro && summary.expenseByCategory.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Dettaglio categorie
            </h3>
            <span className="text-[11px] text-slate-500">
              Tocca per esplorare
            </span>
          </div>
          <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-[#151e1b]">
            {summary.expenseByCategory.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectMacro(cat.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate text-sm font-semibold text-white">
                        {cat.name}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        ({cat.transactionCount})
                      </span>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="text-sm font-bold text-white tabular-nums">
                        {formatCurrencyCents(cat.amountCents)}
                      </span>
                      <span className="ml-2 text-xs font-medium text-slate-400 tabular-nums">
                        {formatItalianPercent(cat.percentage)}
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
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
        </section>
      )}

      {/* Livello 1: sottocategorie della macro selezionata */}
      {activeMacro && !activeSub && (
        <section className="space-y-2">
          <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Sottocategorie di {activeMacro.name}
          </h3>
          <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-[#151e1b]">
            {activeMacro.subcategories.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setDrillSubId(sub.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/5"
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
        </section>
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
    </div>
  )
}
