import { FolderTree, ShieldCheck, Sparkles, Upload } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { AnalysisView } from './components/AnalysisView'
import { BottomNav, type AppTab } from './components/BottomNav'
import { CategoriesManager } from './components/CategoriesManager'
import { HomeDashboard } from './components/HomeDashboard'
import { ImportStatementView } from './components/ImportStatementView'
import { InstallAppButton } from './components/InstallAppButton'
import { LockScreen } from './components/LockScreen'
import {
  MovementsView,
  type MovementsSubTab,
} from './components/MovementsView'
import { QuickAddModal } from './components/QuickAddModal'
import { RulesManager } from './components/RulesManager'
import { SecurityAndBackupTab } from './components/SecurityAndBackupTab'
import { appVault, useVaultState } from './db/appVault'
import { shouldShowBackupReminder } from './db/backupService'
import type { ChartType } from './db/types'
import { useCategories } from './hooks/useCategories'
import { getTodayIsoDate } from './utils/format'
import {
  createInitialPeriodState,
  type PeriodState,
} from './utils/periods'

export function App() {
  const vault = useVaultState()
  const [activeTab, setActiveTab] = useState<AppTab>('home')
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const [movementsSubTab, setMovementsSubTab] =
    useState<MovementsSubTab>('uncategorized')
  const [settingsSubTab, setSettingsSubTab] = useState<
    'import' | 'rules' | 'categories' | 'backup'
  >('import')
  const [periodState, setPeriodState] = useState<PeriodState>(() =>
    createInitialPeriodState(getTodayIsoDate()),
  )

  useEffect(() => {
    void appVault.initialize()
  }, [])

  // Applica tema Chiaro / Scuro / Automatico
  useEffect(() => {
    const pref = vault.settings.theme ?? 'dark'
    const apply = () => {
      const prefersLight =
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: light)').matches
      const isLight = pref === 'light' || (pref === 'auto' && prefersLight)
      document.documentElement.classList.toggle('theme-light', isLight)
      const metaTheme = document.querySelector('meta[name="theme-color"]')
      if (metaTheme) {
        metaTheme.setAttribute('content', isLight ? '#f4f7f6' : '#101715')
      }
    }
    apply()

    if (pref !== 'auto' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [vault.settings.theme])

  // Auto-blocco dopo 30 secondi in background quando la cifratura è attiva
  useEffect(() => {
    const lockAfterSec = vault.settings.autoLockSeconds ?? 30
    if (!vault.isEncrypted || vault.status !== 'unlocked' || lockAfterSec <= 0) {
      return
    }
    let hiddenAt: number | null = null
    const onVisChange = () => {
      if (document.hidden) {
        hiddenAt = Date.now()
      } else if (hiddenAt !== null) {
        if (Date.now() - hiddenAt >= lockAfterSec * 1000) {
          appVault.lock()
        }
        hiddenAt = null
      }
    }
    document.addEventListener('visibilitychange', onVisChange)
    return () => document.removeEventListener('visibilitychange', onVisChange)
  }, [vault.isEncrypted, vault.status, vault.settings.autoLockSeconds])

  const { byId: categoriesById } = useCategories()

  const transactions = useMemo(
    () =>
      [...vault.data.transactions].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
      ),
    [vault.data.transactions],
  )

  const uncategorizedCount = useMemo(
    () => transactions.filter((t) => t.status === 'uncategorized').length,
    [transactions],
  )

  const showBackupReminder = useMemo(
    () =>
      shouldShowBackupReminder(
        vault.settings.lastBackupAt,
        vault.settings.backupReminderSnoozedUntil,
        transactions.length,
      ),
    [
      vault.settings.lastBackupAt,
      vault.settings.backupReminderSnoozedUntil,
      transactions.length,
    ],
  )

  const handleToggleChartType = async (next: ChartType) => {
    await appVault.updateSettings({ chartType: next })
  }

  const handleJumpToMonthOnHome = (year: number, monthIndex0: number) => {
    const mm = String(monthIndex0 + 1).padStart(2, '0')
    setPeriodState((prev) => ({
      ...prev,
      mode: 'month',
      anchorDate: `${year}-${mm}-01`,
    }))
    setActiveTab('home')
  }

  if (vault.status === 'booting') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0d1311] text-sm text-slate-400">
        Inizializzazione archivio locale...
      </div>
    )
  }

  if (vault.status === 'locked') {
    return <LockScreen />
  }

  const chartType: ChartType = vault.settings.chartType ?? 'doughnut'

  return (
    <div className="min-h-screen bg-[#0d1311] pb-24 text-slate-100">
      <main className="mx-auto max-w-lg px-4 pt-4">
        {activeTab === 'home' && (
          <HomeDashboard
            transactions={transactions}
            savingsEntries={vault.data.savingsEntries ?? []}
            categoriesById={categoriesById}
            globalUncategorizedCount={uncategorizedCount}
            periodState={periodState}
            onChangePeriod={setPeriodState}
            chartType={chartType}
            onToggleChartType={(next) => void handleToggleChartType(next)}
            onOpenUncategorized={() => {
              setMovementsSubTab('uncategorized')
              setActiveTab('movements')
            }}
            onOpenAllMovements={() => {
              setMovementsSubTab('all')
              setActiveTab('movements')
            }}
            onOpenImport={() => {
              setSettingsSubTab('import')
              setActiveTab('settings')
            }}
            isEncrypted={vault.isEncrypted}
            onLockApp={() => appVault.lock()}
            showBackupReminder={showBackupReminder}
            onOpenBackup={() => {
              setSettingsSubTab('backup')
              setActiveTab('settings')
            }}
            onSnoozeBackupReminder={() => {
              const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
              void appVault.updateSettings({
                backupReminderSnoozedUntil: Date.now() + sevenDaysMs,
              })
            }}
            isLightTheme={
              (vault.settings.theme ?? 'dark') === 'light' ||
              ((vault.settings.theme ?? 'dark') === 'auto' &&
                typeof window !== 'undefined' &&
                window.matchMedia?.('(prefers-color-scheme: light)').matches)
            }
            onToggleTheme={() => {
              const curLight =
                (vault.settings.theme ?? 'dark') === 'light' ||
                ((vault.settings.theme ?? 'dark') === 'auto' &&
                  window.matchMedia?.('(prefers-color-scheme: light)').matches)
              void appVault.updateSettings({
                theme: curLight ? 'dark' : 'light',
              })
            }}
          />
        )}

        {activeTab === 'movements' && (
          <MovementsView
            transactions={transactions}
            categoriesById={categoriesById}
            subTab={movementsSubTab}
            onChangeSubTab={setMovementsSubTab}
          />
        )}

        {activeTab === 'analysis' && (
          <AnalysisView
            transactions={transactions}
            categoriesById={categoriesById}
            periodState={periodState}
            onChangePeriod={setPeriodState}
            chartType={chartType}
            onToggleChartType={(next) => void handleToggleChartType(next)}
            onSelectMonthOnHome={handleJumpToMonthOnHome}
          />
        )}

        {activeTab === 'settings' && (
          <div className="space-y-4">
            <header>
              <h1 className="text-xl font-bold text-white">Gestione</h1>
              <p className="text-xs text-slate-400">
                Importa file, regole, categorie, sicurezza e backup
              </p>
            </header>

            <InstallAppButton compact />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSettingsSubTab('import')}
                className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition ${
                  settingsSubTab === 'import'
                    ? 'border-[#45b398]/50 bg-[#45b398]/15 text-[#7de4ca]'
                    : 'border-white/10 bg-[#151e1b] text-slate-300 hover:bg-white/5'
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/5">
                  <Upload className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Importa</div>
                  <div className="truncate text-[10px] opacity-75">
                    CSV, Excel, PDF
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSettingsSubTab('rules')}
                className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition ${
                  settingsSubTab === 'rules'
                    ? 'border-[#45b398]/50 bg-[#45b398]/15 text-[#7de4ca]'
                    : 'border-white/10 bg-[#151e1b] text-slate-300 hover:bg-white/5'
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/5">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Regole</div>
                  <div className="truncate text-[10px] opacity-75">
                    Auto-categorie
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSettingsSubTab('categories')}
                className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition ${
                  settingsSubTab === 'categories'
                    ? 'border-[#45b398]/50 bg-[#45b398]/15 text-[#7de4ca]'
                    : 'border-white/10 bg-[#151e1b] text-slate-300 hover:bg-white/5'
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/5">
                  <FolderTree className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Categorie</div>
                  <div className="truncate text-[10px] opacity-75">
                    Macro e sottocat.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSettingsSubTab('backup')}
                className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition ${
                  settingsSubTab === 'backup'
                    ? 'border-[#45b398]/50 bg-[#45b398]/15 text-[#7de4ca]'
                    : 'border-white/10 bg-[#151e1b] text-slate-300 hover:bg-white/5'
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/5">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Sicurezza</div>
                  <div className="truncate text-[10px] opacity-75">
                    AES-256, Backup, Tema
                  </div>
                </div>
              </button>
            </div>

            {settingsSubTab === 'import' ? (
              <ImportStatementView
                onImportDone={(target) => {
                  if (target === 'movements') {
                    setMovementsSubTab('uncategorized')
                  }
                  setActiveTab(target)
                }}
              />
            ) : settingsSubTab === 'rules' ? (
              <RulesManager />
            ) : settingsSubTab === 'categories' ? (
              <CategoriesManager />
            ) : (
              <SecurityAndBackupTab />
            )}
          </div>
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenQuickAdd={() => setQuickAddOpen(true)}
        uncategorizedCount={uncategorizedCount}
      />

      <QuickAddModal
        isOpen={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
      />
    </div>
  )
}

export default App
