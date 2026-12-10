import {
  AlertTriangle,
  Check,
  Download,
  KeyRound,
  Lock,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  SunMoon,
  Upload,
} from 'lucide-react'
import { useState } from 'react'
import { appVault, useVaultState } from '../db/appVault'
import {
  buildEncryptedBackupJson,
  buildPlainBackupJson,
  decryptBackupFile,
  parseBackupFileText,
  restoreBackupIntoSession,
  type ParsedBackupFile,
  type PlainBackupFile,
} from '../db/backupService'
import type { ThemePreference } from '../db/types'
import { formatShortItalianDate, getTodayIsoDate } from '../utils/format'

export function SecurityAndBackupTab() {
  const vault = useVaultState()
  const [feedback, setFeedback] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Backup Export
  const [backupPass, setBackupPass] = useState('')
  const [showPlainExportConfirm, setShowPlainExportConfirm] = useState(false)

  // Backup Restore
  const [pendingParsedBackup, setPendingParsedBackup] =
    useState<ParsedBackupFile | null>(null)
  const [pendingPlainBackup, setPendingPlainBackup] =
    useState<PlainBackupFile | null>(null)
  const [restorePass, setRestorePass] = useState('')

  // Sicurezza Vault
  const [newPass, setNewPass] = useState('')
  const [confirmPass, setConfirmPass] = useState('')
  const [currentPassForChange, setCurrentPassForChange] = useState('')
  const [securityAction, setSecurityAction] = useState<
    'none' | 'enable' | 'change' | 'disable'
  >('none')

  const showSuccess = (msg: string) => {
    setError(null)
    setFeedback(msg)
    setTimeout(() => setFeedback(null), 4000)
  }

  const triggerDownload = (filename: string, content: string) => {
    const blob = new Blob([content], {
      type: 'application/json;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportEncrypted = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const json = await buildEncryptedBackupJson(
        vault.data,
        vault.settings.chartType,
        backupPass,
      )
      triggerDownload(
        `spese-backup-cifrato-${getTodayIsoDate()}.spese-backup.json`,
        json,
      )
      await appVault.updateSettings({
        lastBackupAt: Date.now(),
        backupReminderSnoozedUntil: null,
      })
      setBackupPass('')
      showSuccess('Backup cifrato AES-256 esportato con successo!')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore esportazione backup')
    } finally {
      setBusy(false)
    }
  }

  const handleExportPlain = async () => {
    setError(null)
    const json = buildPlainBackupJson(vault.data, vault.settings.chartType)
    triggerDownload(`spese-backup-${getTodayIsoDate()}.json`, json)
    await appVault.updateSettings({
      lastBackupAt: Date.now(),
      backupReminderSnoozedUntil: null,
    })
    setShowPlainExportConfirm(false)
    showSuccess('Backup JSON esportato.')
  }

  const handleSelectBackupFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setPendingParsedBackup(null)
    setPendingPlainBackup(null)
    setRestorePass('')
    try {
      const text = await file.text()
      const parsed = parseBackupFileText(text)
      if (parsed.encrypted) {
        setPendingParsedBackup(parsed)
      } else {
        setPendingPlainBackup(parsed.backup)
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossibile leggere il backup.',
      )
    }
  }

  const handleDecryptPendingBackup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pendingParsedBackup || !pendingParsedBackup.encrypted) return
    setError(null)
    setBusy(true)
    try {
      const plain = await decryptBackupFile(
        pendingParsedBackup.envelope,
        restorePass,
      )
      setPendingPlainBackup(plain)
      setPendingParsedBackup(null)
      setRestorePass('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password errata')
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmRestore = async () => {
    if (!pendingPlainBackup) return
    setError(null)
    setBusy(true)
    try {
      await restoreBackupIntoSession(appVault, pendingPlainBackup)
      setPendingPlainBackup(null)
      showSuccess('Backup ripristinato correttamente!')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore ripristino')
    } finally {
      setBusy(false)
    }
  }

  const handleEnableEncryption = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (newPass.trim().length < 4) {
      setError('Inserisci almeno 4 caratteri.')
      return
    }
    if (newPass !== confirmPass) {
      setError('I due PIN / password non coincidono.')
      return
    }
    setBusy(true)
    try {
      await appVault.enableEncryption(newPass)
      setNewPass('')
      setConfirmPass('')
      setSecurityAction('none')
      showSuccess('Cifratura AES-256 attivata! I dati locali ora sono cifrati.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore attivazione')
    } finally {
      setBusy(false)
    }
  }

  const handleChangePass = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (newPass.trim().length < 4) {
      setError('La nuova password deve avere almeno 4 caratteri.')
      return
    }
    if (newPass !== confirmPass) {
      setError('Le nuove password non coincidono.')
      return
    }
    setBusy(true)
    try {
      await appVault.changePassphrase(currentPassForChange, newPass)
      setCurrentPassForChange('')
      setNewPass('')
      setConfirmPass('')
      setSecurityAction('none')
      showSuccess('Password / PIN aggiornati con successo.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Errore cambio password')
    } finally {
      setBusy(false)
    }
  }

  const handleDisableEncryption = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await appVault.disableEncryption(currentPassForChange)
      setCurrentPassForChange('')
      setSecurityAction('none')
      showSuccess('Cifratura disattivata.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password errata')
    } finally {
      setBusy(false)
    }
  }

  const lastBackupText = vault.settings.lastBackupAt
    ? formatShortItalianDate(
        new Date(vault.settings.lastBackupAt).toISOString().slice(0, 10),
      )
    : 'Mai eseguito'

  return (
    <div className="space-y-4 pb-10">
      {feedback && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200">
          <Check className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* SEZIONE 0: TEMA CHIARO / SCURO */}
      <section className="space-y-2.5 rounded-2xl border border-white/10 bg-[#151e1b] p-4">
        <div className="flex items-center gap-2">
          <SunMoon className="h-4 w-4 text-[#52c4a8]" />
          <h2 className="text-sm font-bold text-white">Aspetto / Tema</h2>
        </div>
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#0d1311] p-1">
          {(
            [
              { value: 'dark', label: 'Scuro' },
              { value: 'light', label: 'Chiaro' },
              { value: 'auto', label: 'Automatico' },
            ] as { value: ThemePreference; label: string }[]
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => void appVault.updateSettings({ theme: opt.value })}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                (vault.settings.theme ?? 'dark') === opt.value
                  ? 'bg-[#45b398]/25 text-[#7de4ca]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* SEZIONE 1: MASSIMA SICUREZZA AES-256 */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#151e1b] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {vault.isEncrypted ? (
              <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-5 w-5 shrink-0 text-amber-300" />
            )}
            <div>
              <h2 className="text-sm font-bold text-white">
                Sicurezza &amp; Cifratura AES-256
              </h2>
              <p className="text-xs text-slate-400">
                {vault.isEncrypted
                  ? 'Attiva: i dati in IndexedDB sono cifrati e protetti da PIN/password.'
                  : 'Non attiva: attiva per cifrare i dati sul dispositivo e bloccare l’app.'}
              </p>
            </div>
          </div>

          {vault.isEncrypted && (
            <button
              type="button"
              onClick={() => appVault.lock()}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
            >
              <Lock className="h-3.5 w-3.5" />
              Blocca ora
            </button>
          )}
        </div>

        {!vault.isEncrypted && securityAction === 'none' && (
          <button
            type="button"
            onClick={() => {
              setSecurityAction('enable')
              setError(null)
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#45b398] py-3 text-xs font-bold text-[#071612] hover:bg-[#52c4a8]"
          >
            <Shield className="h-4 w-4" />
            Attiva cifratura AES-256 e blocco PIN/Password
          </button>
        )}

        {vault.isEncrypted && securityAction === 'none' && (
          <div className="space-y-2.5">
            <label className="flex items-center justify-between gap-2 rounded-xl bg-[#0d1311]/70 px-3 py-2 text-xs text-slate-200">
              <span>Blocca automaticamente dopo 30s in background</span>
              <input
                type="checkbox"
                checked={(vault.settings.autoLockSeconds ?? 30) > 0}
                onChange={(e) =>
                  void appVault.updateSettings({
                    autoLockSeconds: e.target.checked ? 30 : null,
                  })
                }
                className="h-4 w-4 accent-[#45b398]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSecurityAction('change')
                  setError(null)
                }}
                className="rounded-xl bg-white/5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
              >
                Cambia password
              </button>
              <button
                type="button"
                onClick={() => {
                  setSecurityAction('disable')
                  setError(null)
                }}
                className="rounded-xl bg-rose-500/10 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
              >
                Disattiva cifratura
              </button>
            </div>
          </div>
        )}

        {securityAction === 'enable' && (
          <form
            onSubmit={(e) => void handleEnableEncryption(e)}
            className="space-y-2.5 rounded-xl border border-[#45b398]/30 bg-[#0d1311] p-3"
          >
            <p className="text-[11px] text-amber-200/90 leading-relaxed">
              <strong>Importante:</strong> non c&rsquo;è nessun server per il
              recupero password. Se la dimentichi, potrai recuperare i dati solo
              da un backup salvato.
            </p>
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Nuovo PIN o password (min. 4 caratteri)"
              className="w-full rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white focus:border-[#45b398] focus:outline-none"
            />
            <input
              type="password"
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              placeholder="Ripeti PIN o password"
              className="w-full rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white focus:border-[#45b398] focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-xl bg-[#45b398] py-2 text-xs font-bold text-[#071612]"
              >
                {busy ? 'Cifratura...' : 'Attiva protezione'}
              </button>
              <button
                type="button"
                onClick={() => setSecurityAction('none')}
                className="rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-300"
              >
                Annulla
              </button>
            </div>
          </form>
        )}

        {securityAction === 'change' && (
          <form
            onSubmit={(e) => void handleChangePass(e)}
            className="space-y-2.5 rounded-xl border border-white/10 bg-[#0d1311] p-3"
          >
            <input
              type="password"
              value={currentPassForChange}
              onChange={(e) => setCurrentPassForChange(e.target.value)}
              placeholder="PIN / password attuali"
              className="w-full rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white"
            />
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Nuovo PIN / password"
              className="w-full rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white"
            />
            <input
              type="password"
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              placeholder="Conferma nuovo PIN / password"
              className="w-full rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-xl bg-[#45b398] py-2 text-xs font-bold text-[#071612]"
              >
                Salva nuova password
              </button>
              <button
                type="button"
                onClick={() => setSecurityAction('none')}
                className="rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-300"
              >
                Annulla
              </button>
            </div>
          </form>
        )}

        {securityAction === 'disable' && (
          <form
            onSubmit={(e) => void handleDisableEncryption(e)}
            className="space-y-2.5 rounded-xl border border-rose-500/30 bg-[#0d1311] p-3"
          >
            <div className="text-xs text-rose-200">
              Inserisci la password attuale per rimuovere la cifratura:
            </div>
            <input
              type="password"
              value={currentPassForChange}
              onChange={(e) => setCurrentPassForChange(e.target.value)}
              placeholder="PIN / password attuali"
              className="w-full rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-xl bg-rose-500/25 py-2 text-xs font-bold text-rose-200"
              >
                Conferma disattivazione
              </button>
              <button
                type="button"
                onClick={() => setSecurityAction('none')}
                className="rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-300"
              >
                Annulla
              </button>
            </div>
          </form>
        )}
      </section>

      {/* SEZIONE 2: BACKUP COMPLETO & RIPRISTINO */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#151e1b] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-[#52c4a8]" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Backup completo dati
              </h2>
              <p className="text-xs text-slate-400">
                Ultimo backup: <strong className="text-slate-200">{lastBackupText}</strong>
              </p>
            </div>
          </div>
          <span className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-slate-300">
            {vault.data.transactions.length} movimenti
          </span>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Salva tutto (movimenti, categorie, regole e profili colonne). I dati
          locali si perdono se cancelli i dati del browser o cambi telefono.
        </p>

        {/* Export cifrato (consigliato) */}
        <form
          onSubmit={(e) => void handleExportEncrypted(e)}
          className="space-y-2 rounded-xl border border-[#45b398]/25 bg-[#0d1311]/80 p-3"
        >
          <div className="text-xs font-semibold text-[#7de4ca]">
            Esporta backup cifrato AES-256 (consigliato)
          </div>
          <div className="flex gap-2">
            <input
              type="password"
              value={backupPass}
              onChange={(e) => setBackupPass(e.target.value)}
              placeholder="Password per cifrare il file (min. 4 car.)"
              className="flex-1 rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white focus:border-[#45b398] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || backupPass.trim().length < 4}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#45b398] px-3.5 py-2 text-xs font-bold text-[#071612] disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              Esporta
            </button>
          </div>
        </form>

        {/* Export in chiaro opzionale */}
        {!showPlainExportConfirm ? (
          <button
            type="button"
            onClick={() => setShowPlainExportConfirm(true)}
            className="text-xs text-slate-400 hover:text-slate-200 underline"
          >
            Oppure esporta JSON non cifrato
          </button>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
            <span>Il file JSON sarà leggibile senza password. Confermi?</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => void handleExportPlain()}
                className="rounded-lg bg-amber-400 px-2.5 py-1 font-bold text-slate-900"
              >
                Scarica
              </button>
              <button
                type="button"
                onClick={() => setShowPlainExportConfirm(false)}
                className="rounded-lg bg-white/10 px-2 py-1 text-slate-200"
              >
                No
              </button>
            </div>
          </div>
        )}

        {/* Ripristino da Backup */}
        <div className="border-t border-white/10 pt-3 space-y-2.5">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 py-3 text-xs font-semibold text-white hover:bg-white/10">
            <Upload className="h-4 w-4 text-[#52c4a8]" />
            <span>Ripristina da un file di backup</span>
            <input
              type="file"
              accept=".json"
              onChange={(e) => void handleSelectBackupFile(e)}
              className="hidden"
            />
          </label>

          {pendingParsedBackup && pendingParsedBackup.encrypted && (
            <form
              onSubmit={(e) => void handleDecryptPendingBackup(e)}
              className="space-y-2 rounded-xl border border-[#45b398]/30 bg-[#0d1311] p-3"
            >
              <div className="text-xs font-semibold text-white">
                Questo backup è cifrato: inserisci la password per aprirlo
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={restorePass}
                  onChange={(e) => setRestorePass(e.target.value)}
                  placeholder="Password del backup..."
                  autoFocus
                  className="flex-1 rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={busy || !restorePass}
                  className="rounded-xl bg-[#45b398] px-3 py-2 text-xs font-bold text-[#071612]"
                >
                  Decifra
                </button>
              </div>
            </form>
          )}

          {pendingPlainBackup && (
            <div className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-100">
              <div>
                <strong>Backup pronto:</strong>{' '}
                {pendingPlainBackup.data.transactions.length} movimenti,{' '}
                {pendingPlainBackup.data.categories.length} categorie,{' '}
                {pendingPlainBackup.data.rules.length} regole.
                <div className="mt-1 text-[11px] text-amber-200/80">
                  Il ripristino sostituirà i dati attualmente presenti su questo
                  dispositivo.
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmRestore()}
                  className="flex-1 rounded-xl bg-amber-400 py-2 font-bold text-slate-950"
                >
                  Conferma ripristino
                </button>
                <button
                  type="button"
                  onClick={() => setPendingPlainBackup(null)}
                  className="rounded-xl bg-white/10 px-3 py-2 text-slate-200"
                >
                  Annulla
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SEZIONE 3: INSTALLAZIONE PWA ANDROID & PRIVACY */}
      <section className="space-y-2 rounded-2xl border border-white/10 bg-[#151e1b] p-4 text-xs text-slate-300">
        <div className="flex items-center gap-2 font-bold text-white">
          <Smartphone className="h-4 w-4 text-[#52c4a8]" />
          <span>Installa come App su Android (Offline)</span>
        </div>
        <ol className="list-decimal space-y-1 pl-4 text-[11px] text-slate-400 leading-relaxed">
          <li>
            Pubblica i file statici gratis su <strong>GitHub Pages</strong> (in
            HTTPS, necessario per le PWA su Android).
          </li>
          <li>
            Apri l&rsquo;indirizzo in <strong>Chrome su Android</strong>, tocca il
            menu <strong>⋮</strong> e scegli{' '}
            <strong>Installa app / Aggiungi a schermata Home</strong>.
          </li>
          <li>
            Dopo la prima apertura funziona anche completamente{' '}
            <strong>offline</strong> e nessun dato lascia mai il tuo telefono.
          </li>
        </ol>
      </section>
    </div>
  )
}
