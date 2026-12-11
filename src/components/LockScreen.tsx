import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { appVault } from '../db/appVault'

export function LockScreen() {
  const [passphrase, setPassphrase] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [unlocking, setUnlocking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!passphrase) return
    setError(null)
    setUnlocking(true)
    try {
      await appVault.unlock(passphrase)
      setPassphrase('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN o password errati.')
    } finally {
      setUnlocking(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0d1311] px-5 text-slate-100">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-sm space-y-5 rounded-3xl border border-white/10 bg-[#151e1b] p-6 shadow-2xl"
      >
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#45b398]/15 text-[#6bd9be] ring-1 ring-[#45b398]/30">
            <Lock className="h-7 w-7" />
          </div>
          <div className="mb-1 text-lg font-extrabold tracking-tight text-white">
            BrokeWall
          </div>
          <div className="mb-3 text-[11px] font-medium text-[#6bd9be]">
            Another BROKE in the WALLet
          </div>
          <h1 className="text-base font-bold text-white">Archivio protetto</h1>
          <p className="mt-1 text-xs text-slate-400">
            Inserisci il PIN o la password per decifrare i tuoi dati locali
            (AES-256).
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-center text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="relative">
          <input
            type={showPass ? 'text' : 'password'}
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="PIN o password..."
            autoFocus
            className="w-full rounded-2xl border border-white/10 bg-[#0d1311] py-3.5 pl-4 pr-11 text-base text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowPass((v) => !v)}
            aria-label={showPass ? 'Nascondi' : 'Mostra'}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200"
          >
            {showPass ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
        </div>

        <button
          type="submit"
          disabled={unlocking || !passphrase}
          className="w-full rounded-2xl bg-[#45b398] py-3.5 text-sm font-bold text-[#071612] shadow-lg transition hover:bg-[#52c4a8] disabled:opacity-45"
        >
          {unlocking ? 'Decifratura in corso...' : 'Sblocca'}
        </button>

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-[#52c4a8]" />
          <span>Cifratura 100% locale sul dispositivo</span>
        </div>
      </form>
    </div>
  )
}
