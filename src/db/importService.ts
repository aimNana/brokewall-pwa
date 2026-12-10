import type { ParsedPreviewRow } from '../utils/statementParser'
import type { SpeseDatabase } from './database'
import type { ImportBatch, ImportMapping, Transaction } from './types'
import { getVaultSession } from './vaultSession'

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function buildHeaderSignature(headers: string[]): string {
  return headers.map((h) => h.trim().toLowerCase()).join('|')
}

export async function getExistingDedupCounts(
  database: SpeseDatabase,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    for (const tx of session.getUnlockedData().transactions) {
      counts.set(tx.dedupKey, (counts.get(tx.dedupKey) ?? 0) + 1)
    }
    return counts
  }

  await database.transactions.each((tx) => {
    counts.set(tx.dedupKey, (counts.get(tx.dedupKey) ?? 0) + 1)
  })
  return counts
}

export async function getSavedImportMappings(
  database: SpeseDatabase,
): Promise<ImportMapping[]> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    return [...session.getUnlockedData().importMappings].sort(
      (a, b) => b.lastUsedAt - a.lastUsedAt,
    )
  }
  return database.importMappings.orderBy('lastUsedAt').reverse().toArray()
}

export function findMatchingMappingForRows(
  rows: string[][],
  savedMappings: ImportMapping[],
): ImportMapping | null {
  if (savedMappings.length === 0) return null

  const scanLimit = Math.min(rows.length, 20)
  for (const mapping of savedMappings) {
    if (!mapping.headerSignature) continue
    for (let i = 0; i < scanLimit; i++) {
      if (buildHeaderSignature(rows[i]) === mapping.headerSignature) {
        return mapping
      }
    }
  }
  return null
}

export async function saveImportMapping(
  database: SpeseDatabase,
  mapping: Omit<ImportMapping, 'id' | 'lastUsedAt'> & { id?: string },
): Promise<ImportMapping> {
  const cleanName = mapping.name.trim() || 'Predefinita'
  const session = getVaultSession(database)

  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const existing = mapping.id
      ? data.importMappings.find((m) => m.id === mapping.id)
      : data.importMappings.find(
          (m) => m.name.toLowerCase() === cleanName.toLowerCase(),
        )
    const id =
      existing?.id ??
      mapping.id ??
      `map-${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '_')}-${Date.now()}`
    const saved: ImportMapping = {
      ...mapping,
      name: cleanName,
      id,
      lastUsedAt: Date.now(),
    }
    const others = data.importMappings.filter((m) => m.id !== id)
    await session.commitEncryptedData({
      ...data,
      importMappings: [saved, ...others],
    })
    return saved
  }

  const existing = mapping.id
    ? await database.importMappings.get(mapping.id)
    : await database.importMappings
        .filter((m) => m.name.toLowerCase() === cleanName.toLowerCase())
        .first()

  const id =
    existing?.id ??
    mapping.id ??
    `map-${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '_')}-${Date.now()}`

  const saved: ImportMapping = {
    ...mapping,
    name: cleanName,
    id,
    lastUsedAt: Date.now(),
  }
  await database.importMappings.put(saved)
  await session?.reloadFromDexie()
  return saved
}

export async function deleteImportMapping(
  database: SpeseDatabase,
  id: string,
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      importMappings: data.importMappings.filter((m) => m.id !== id),
    })
    return
  }

  await database.importMappings.delete(id)
  await session?.reloadFromDexie()
}

export async function commitImportedRows(
  database: SpeseDatabase,
  rows: ParsedPreviewRow[],
  meta: { fileName?: string; profileName?: string } = {},
): Promise<{ importedCount: number; skippedDuplicates: number; batchId: string | null }> {
  const toInsert: Transaction[] = []
  let skippedDuplicates = 0
  const now = Date.now()
  const batchId = makeId('batch')

  for (const row of rows) {
    if (row.isDuplicate) {
      skippedDuplicates++
      continue
    }

    const hasCategory = Boolean(row.categoryId) && row.status !== 'ignored'
    toInsert.push({
      id: makeId('tx'),
      date: row.date,
      amountCents: row.amountCents,
      type: row.type,
      originalDescription: row.originalDescription,
      customName: row.customName.trim() || row.originalDescription,
      note: row.note.trim() || undefined,
      categoryId: row.categoryId,
      subcategoryId: row.categoryId ? row.subcategoryId : null,
      status:
        row.status === 'ignored'
          ? 'ignored'
          : hasCategory
            ? 'categorized'
            : 'uncategorized',
      source: 'import',
      dedupKey: row.dedupKey,
      importBatchId: batchId,
      isRecurring: false,
      recurringPeriod: null,
      createdAt: now,
      updatedAt: now,
    })
  }

  if (toInsert.length === 0) {
    return { importedCount: 0, skippedDuplicates, batchId: null }
  }

  const batch: ImportBatch = {
    id: batchId,
    fileName: meta.fileName?.trim() || 'estratto-conto',
    profileName: meta.profileName?.trim() || 'Predefinito',
    importedAt: now,
    transactionCount: toInsert.length,
  }

  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: [...data.transactions, ...toInsert],
      importBatches: [batch, ...(data.importBatches ?? [])],
    })
    return {
      importedCount: toInsert.length,
      skippedDuplicates,
      batchId,
    }
  }

  await database.transaction(
    'rw',
    database.transactions,
    database.importBatches,
    async () => {
      await database.transactions.bulkAdd(toInsert)
      await database.importBatches.put(batch)
    },
  )
  await session?.reloadFromDexie()

  return {
    importedCount: toInsert.length,
    skippedDuplicates,
    batchId,
  }
}

export async function undoImportBatch(
  database: SpeseDatabase,
  batchId: string,
): Promise<number> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const before = data.transactions.length
    const nextTransactions = data.transactions.filter(
      (t) => t.importBatchId !== batchId,
    )
    const removed = before - nextTransactions.length
    await session.commitEncryptedData({
      ...data,
      transactions: nextTransactions,
      importBatches: (data.importBatches ?? []).filter((b) => b.id !== batchId),
    })
    return removed
  }

  let removed = 0
  await database.transaction(
    'rw',
    database.transactions,
    database.importBatches,
    async () => {
      removed = await database.transactions
        .where('importBatchId')
        .equals(batchId)
        .delete()
      await database.importBatches.delete(batchId)
    },
  )
  await session?.reloadFromDexie()
  return removed
}
