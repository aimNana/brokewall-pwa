import type { SpeseDatabase } from './database'
import type { SavingsEntry, SavingsEntryKind } from './types'
import { getVaultSession } from './vaultSession'

function makeSavingsId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sav-${crypto.randomUUID()}`
  }
  return `sav-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function computeSavingsBalanceCents(entries: SavingsEntry[]): number {
  return entries.reduce((sum, e) => sum + e.deltaCents, 0)
}

export async function addSavingsMovement(
  database: SpeseDatabase,
  params: {
    kind: 'deposit' | 'withdrawal'
    amountCents: number
    date: string
    note?: string
  },
): Promise<SavingsEntry> {
  if (params.amountCents <= 0) {
    throw new Error('Inserisci un importo maggiore di zero.')
  }

  const entry: SavingsEntry = {
    id: makeSavingsId(),
    date: params.date,
    deltaCents:
      params.kind === 'deposit' ? params.amountCents : -params.amountCents,
    kind: params.kind,
    note:
      params.note?.trim() ||
      (params.kind === 'deposit' ? 'Versamento risparmi' : 'Prelievo risparmi'),
    createdAt: Date.now(),
  }

  return persistSavingsEntry(database, entry)
}

export async function setSavingsTargetBalance(
  database: SpeseDatabase,
  params: {
    targetBalanceCents: number
    date: string
    note?: string
  },
): Promise<SavingsEntry | null> {
  if (params.targetBalanceCents < 0) {
    throw new Error('Il saldo risparmi non può essere negativo.')
  }

  const session = getVaultSession(database)
  const existing = session?.isEncryptedActive()
    ? (session.getUnlockedData().savingsEntries ?? [])
    : await database.savingsEntries.toArray()

  const currentCents = computeSavingsBalanceCents(existing)
  const deltaCents = params.targetBalanceCents - currentCents
  if (deltaCents === 0) return null

  const entry: SavingsEntry = {
    id: makeSavingsId(),
    date: params.date,
    deltaCents,
    kind: 'adjustment' satisfies SavingsEntryKind,
    note: params.note?.trim() || 'Aggiornamento saldo conto risparmi',
    createdAt: Date.now(),
  }

  return persistSavingsEntry(database, entry)
}

async function persistSavingsEntry(
  database: SpeseDatabase,
  entry: SavingsEntry,
): Promise<SavingsEntry> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      savingsEntries: [entry, ...(data.savingsEntries ?? [])],
    })
    return entry
  }

  await database.savingsEntries.put(entry)
  await session?.reloadFromDexie()
  return entry
}

export async function deleteSavingsEntry(
  database: SpeseDatabase,
  entryId: string,
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      savingsEntries: (data.savingsEntries ?? []).filter((e) => e.id !== entryId),
    })
    return
  }

  await database.savingsEntries.delete(entryId)
  await session?.reloadFromDexie()
}
