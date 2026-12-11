import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildEncryptedBackupJson,
  buildPlainBackupJson,
  decryptBackupFile,
  parseBackupFileText,
  restoreBackupIntoSession,
  shouldShowBackupReminder,
} from '../backupService'
import { SpeseDatabase } from '../database'
import { createManualTransaction } from '../transactionService'
import { VaultSession } from '../vaultSession'

describe('Cifratura AES-256 (VaultSession) e Backup', () => {
  let testDb: SpeseDatabase
  let session: VaultSession

  beforeEach(async () => {
    testDb = new SpeseDatabase(`test-vault-${Math.random().toString(36).slice(2)}`)
    session = new VaultSession(testDb)
    await session.initialize()
  })

  afterEach(async () => {
    await testDb.delete()
  })

  it('attiva cifratura AES-256, svuota le tabelle in chiaro su IndexedDB e protegge con unlock/lock', async () => {
    await createManualTransaction(testDb, {
      name: 'Just Eat',
      amountCents: 1800,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })

    expect(await testDb.transactions.count()).toBe(1)

    await session.enableEncryption('segreto123')
    expect(session.getSnapshot().status).toBe('unlocked')
    // Su IndexedDB non deve restare NIENTE in chiaro!
    expect(await testDb.transactions.count()).toBe(0)
    expect(await testDb.categories.count()).toBe(0)
    expect(await testDb.rules.count()).toBe(0)
    const vaultRow = await testDb.secureVault.get('main')
    expect(vaultRow?.ciphertextBase64.length).toBeGreaterThan(20)

    // Aggiunge un movimento mentre cifrato
    await createManualTransaction(testDb, {
      name: 'Lidl',
      amountCents: 4500,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })
    expect(session.getUnlockedData().transactions).toHaveLength(2)
    expect(await testDb.transactions.count()).toBe(0)

    // Blocca: i dati in RAM spariscono
    session.lock()
    expect(session.getSnapshot().status).toBe('locked')
    expect(session.getSnapshot().data.transactions).toHaveLength(0)

    // Password errata rifiutata
    await expect(session.unlock('sbagliata')).rejects.toThrow()

    // Password corretta decifra tutto
    await session.unlock('segreto123')
    expect(session.getSnapshot().status).toBe('unlocked')
    expect(session.getUnlockedData().transactions).toHaveLength(2)

    // Disattivazione riporta in chiaro e cancella secureVault
    await session.disableEncryption('segreto123')
    expect(session.getSnapshot().status).toBe('ready-unencrypted')
    expect(await testDb.transactions.count()).toBe(2)
    expect(await testDb.secureVault.get('main')).toBeUndefined()
  })

  it('esporta backup cifrato AES-256, rifiuta password errata e ripristina correttamente', async () => {
    await createManualTransaction(testDb, {
      name: 'Netflix',
      amountCents: 1299,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })

    const encryptedText = await buildEncryptedBackupJson(
      session.getUnlockedData(),
      'doughnut',
      'backupPass99',
    )
    const parsed = parseBackupFileText(encryptedText)
    expect(parsed.encrypted).toBe(true)

    if (parsed.encrypted) {
      await expect(
        decryptBackupFile(parsed.envelope, 'passwordErrata'),
      ).rejects.toThrow()

      const decrypted = await decryptBackupFile(parsed.envelope, 'backupPass99')
      expect(decrypted.data.transactions).toHaveLength(1)

      // Ripristina in una nuova sessione cifrata
      const db2 = new SpeseDatabase(`test-vault-2-${Math.random().toString(36).slice(2)}`)
      const session2 = new VaultSession(db2)
      await session2.initialize()
      await session2.enableEncryption('altroPin')
      await restoreBackupIntoSession(session2, decrypted)
      expect(session2.getUnlockedData().transactions).toHaveLength(1)
      expect(session2.getUnlockedData().transactions[0].customName).toBe('Netflix')
      await db2.delete()
    }

    // Anche il backup in chiaro (sia nuovo brokewall-pwa sia legacy spese-pwa) viene riconosciuto
    const plainJson = buildPlainBackupJson(session.getUnlockedData(), 'horizontalBar')
    const parsedPlain = parseBackupFileText(plainJson)
    expect(parsedPlain.encrypted).toBe(false)

    const legacyJson = plainJson.replace('"brokewall-pwa"', '"spese-pwa"')
    const parsedLegacy = parseBackupFileText(legacyJson)
    expect(parsedLegacy.encrypted).toBe(false)
  })

  it('gestisce correttamente il promemoria mensile di backup', () => {
    const now = Date.UTC(2026, 11, 10)
    const twentyDaysAgo = now - 20 * 86400000
    const thirtyOneDaysAgo = now - 31 * 86400000

    expect(shouldShowBackupReminder(null, null, 0, now)).toBe(false)
    expect(shouldShowBackupReminder(null, null, 3, now)).toBe(true)
    expect(shouldShowBackupReminder(twentyDaysAgo, null, 3, now)).toBe(false)
    expect(shouldShowBackupReminder(thirtyOneDaysAgo, null, 3, now)).toBe(true)
    expect(
      shouldShowBackupReminder(thirtyOneDaysAgo, now + 86400000, 3, now),
    ).toBe(false)
  })
})
