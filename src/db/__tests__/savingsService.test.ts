import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SpeseDatabase } from '../database'
import {
  addSavingsMovement,
  computeSavingsBalanceCents,
  deleteSavingsEntry,
  setSavingsTargetBalance,
} from '../savingsService'
import { VaultSession } from '../vaultSession'

describe('savingsService (Conto Risparmi)', () => {
  let testDb: SpeseDatabase
  let session: VaultSession

  beforeEach(async () => {
    testDb = new SpeseDatabase(`test-sav-${Math.random().toString(36).slice(2)}`)
    session = new VaultSession(testDb)
    await session.initialize()
  })

  afterEach(async () => {
    await testDb.delete()
  })

  it('gestisce saldo iniziale, versamenti, prelievi e cancellazione senza toccare le spese', async () => {
    await setSavingsTargetBalance(testDb, {
      targetBalanceCents: 500000, // 5.000,00 €
      date: '2026-12-01',
      note: 'Saldo iniziale',
    })
    await addSavingsMovement(testDb, {
      kind: 'deposit',
      amountCents: 30000, // +300 €
      date: '2026-12-05',
      note: 'Quota mese',
    })
    const w = await addSavingsMovement(testDb, {
      kind: 'withdrawal',
      amountCents: 10000, // -100 €
      date: '2026-12-08',
    })

    expect(
      computeSavingsBalanceCents(session.getSnapshot().data.savingsEntries ?? []),
    ).toBe(520000)

    await deleteSavingsEntry(testDb, w.id)
    expect(
      computeSavingsBalanceCents(session.getSnapshot().data.savingsEntries ?? []),
    ).toBe(530000)

    // Verifica totale separazione dalle transazioni ordinarie
    expect(session.getSnapshot().data.transactions).toHaveLength(0)
  })

  it('persiste il Conto Risparmi dentro il vault cifrato AES-256', async () => {
    await session.enableEncryption('pin1234')
    await addSavingsMovement(testDb, {
      kind: 'deposit',
      amountCents: 150000,
      date: '2026-12-10',
    })
    expect(await testDb.savingsEntries.count()).toBe(0)

    session.lock()
    await session.unlock('pin1234')
    expect(
      computeSavingsBalanceCents(session.getSnapshot().data.savingsEntries ?? []),
    ).toBe(150000)
  })
})
