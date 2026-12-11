import { BarChart3, Home, ListOrdered, Plus, Settings } from 'lucide-react'

export type AppTab = 'home' | 'analysis' | 'movements' | 'settings'

interface BottomNavProps {
  activeTab: AppTab
  onSelectTab: (tab: AppTab) => void
  onOpenQuickAdd: () => void
  uncategorizedCount: number
}

export function BottomNav({
  activeTab,
  onSelectTab,
  onOpenQuickAdd,
  uncategorizedCount,
}: BottomNavProps) {
  const itemClass = (tab: AppTab) =>
    `flex flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-colors ${
      activeTab === tab
        ? 'text-[#fbbf24]'
        : 'text-slate-400 hover:text-slate-200'
    }`

  return (
    <nav
      aria-label="Navigazione principale"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#201513]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex h-16 max-w-lg items-center justify-between px-2">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className={itemClass('home')}
        >
          <Home className="h-5 w-5" />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('analysis')}
          className={itemClass('analysis')}
        >
          <BarChart3 className="h-5 w-5" />
          <span>Analisi</span>
        </button>

        <div className="flex flex-1 justify-center">
          <button
            type="button"
            onClick={onOpenQuickAdd}
            aria-label="Aggiungi movimento manuale"
            className="fab-add-btn -mt-7 flex h-14 w-14 items-center justify-center rounded-full border-4 border-[#1b1210] bg-[#f59e0b] text-[#1b1210] shadow-[0_6px_22px_rgba(245,158,11,0.4)] transition-transform active:scale-95 hover:bg-[#fbbf24]"
          >
            <Plus className="h-7 w-7 stroke-[2.5]" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onSelectTab('movements')}
          className={`${itemClass('movements')} relative`}
        >
          <div className="relative">
            <ListOrdered className="h-5 w-5" />
            {uncategorizedCount > 0 && (
              <span className="absolute -right-2.5 -top-1.5 flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#ef745c] px-1 text-[10px] font-bold text-white shadow">
                {uncategorizedCount > 99 ? '99+' : uncategorizedCount}
              </span>
            )}
          </div>
          <span>Movimenti</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          className={itemClass('settings')}
        >
          <Settings className="h-5 w-5" />
          <span>Altro</span>
        </button>
      </div>
    </nav>
  )
}
