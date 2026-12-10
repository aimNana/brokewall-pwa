import { CheckCircle2, Download, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { usePwaInstall } from '../hooks/usePwaInstall'

interface InstallAppButtonProps {
  compact?: boolean
}

export function InstallAppButton({ compact = false }: InstallAppButtonProps) {
  const { isInstalled, canNativeInstall, triggerInstall } = usePwaInstall()
  const [showManualHint, setShowManualHint] = useState(false)

  if (isInstalled) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-300">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>App già installata su questo dispositivo</span>
      </div>
    )
  }

  const handleClick = async () => {
    const res = await triggerInstall()
    if (res === 'manual') {
      setShowManualHint((v) => !v)
    }
  }

  return (
    <div className="space-y-2">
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
              Installa come App sul telefono / PC
            </div>
            <div className="text-[11px] text-slate-300">
              {canNativeInstall
                ? 'Tocca per creare l’icona e usarla offline'
                : 'Crea l’icona nella schermata Home'}
            </div>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#45b398] px-3 py-1.5 text-xs font-bold text-[#071612]">
          <Download className="h-3.5 w-3.5" />
          Installa
        </span>
      </button>

      {showManualHint && (
        <div className="rounded-xl border border-white/10 bg-[#0d1311]/80 p-3 text-[11px] text-slate-300 leading-relaxed space-y-1">
          <div className="font-semibold text-white">
            Se il browser non apre il popup automatico:
          </div>
          <div>
            • <strong>Android (Chrome):</strong> tocca il menu{' '}
            <strong>⋮</strong> in alto a destra →{' '}
            <strong>Installa app</strong> (o{' '}
            <strong>Aggiungi a schermata Home</strong>).
          </div>
          <div>
            • <strong>iPhone (Safari):</strong> tocca{' '}
            <strong>Condividi</strong> in basso →{' '}
            <strong>Aggiungi alla schermata Home</strong>.
          </div>
          <div>
            • <strong>PC (Chrome/Edge):</strong> clicca l&rsquo;icona di
            installazione nella barra degli indirizzi in alto a destra.
          </div>
        </div>
      )}
    </div>
  )
}
