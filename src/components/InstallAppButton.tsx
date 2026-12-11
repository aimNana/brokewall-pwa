import { CheckCircle2, Download, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { usePwaInstall } from '../hooks/usePwaInstall'

interface InstallAppButtonProps {
  compact?: boolean
}

export function InstallAppButton({ compact = false }: InstallAppButtonProps) {
  const { isInstalled, canNativeInstall, triggerInstall } = usePwaInstall()
  const [unavailableNote, setUnavailableNote] = useState(false)

  if (isInstalled) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-300">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>App già installata su questo dispositivo</span>
      </div>
    )
  }

  // Se il browser non espone l'installazione automatica (es. dev locale o Safari iOS),
  // mostra il pulsante solo quando è pronto oppure avvisa in modo chiaro senza muri di testo.
  const handleClick = async () => {
    const res = await triggerInstall()
    if (res === 'unavailable') {
      setUnavailableNote(true)
    }
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`flex w-full items-center justify-between gap-2 rounded-2xl border border-[#45b398]/40 bg-[#45b398]/15 px-4 text-left transition hover:bg-[#45b398]/25 ${
          compact ? 'py-2.5' : 'py-3'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#45b398] text-[#071612]">
            <Smartphone className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-white">
              Installa come App
            </div>
            <div className="text-[11px] text-slate-300">
              {canNativeInstall
                ? 'Pronta: tocca per installare subito'
                : 'Apri su Chrome (HTTPS / GitHub Pages) per installare'}
            </div>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold ${
            canNativeInstall
              ? 'bg-[#45b398] text-[#071612]'
              : 'bg-white/10 text-slate-200'
          }`}
        >
          <Download className="h-3.5 w-3.5" />
          Installa
        </span>
      </button>

      {unavailableNote && !canNativeInstall && (
        <p className="px-1 text-[11px] text-amber-200">
          Questo browser non ha ancora attivato l&rsquo;installazione automatica
          su questa pagina (su iPhone Safari usa Condividi → Aggiungi a
          schermata Home; su Android Chrome usa il link HTTPS di GitHub Pages).
        </p>
      )}
    </div>
  )
}
