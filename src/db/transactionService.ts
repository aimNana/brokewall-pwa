import { buildDedupKey } from '../utils/quickEntry'
import { findMatchingRule } from '../utils/rulesEngine'
import type { SpeseDatabase } from './database'
import type {
  FlowKind,
  RecurringPeriod,
  Rule,
  Transaction,
  TransactionSplit,
} from './types'
import { getVaultSession } from './vaultSession'

function makeTxId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tx-${crypto.randomUUID()}`
  }
  return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export interface CreateManualTransactionInput {
  name: string
  amountCents: number
  type: FlowKind
  date: string
  categoryId: string | null
  subcategoryId: string | null
  note?: string
  reimbursedCents?: number
}

export async function createManualTransaction(
  database: SpeseDatabase,
  input: CreateManualTransactionInput,
): Promise<Transaction> {
  const cleanName = input.name.trim()
  if (!cleanName) throw new Error('Il nome del movimento è obbligatorio')
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error("L'importo deve essere maggiore di zero")
  }

  const session = getVaultSession(database)
  let resolvedCategoryId = input.categoryId
  let resolvedSubcategoryId = input.categoryId ? input.subcategoryId : null

  if (!resolvedCategoryId) {
    const rules = session?.isEncryptedActive()
      ? session.getUnlockedData().rules
      : await database.rules.toArray()
    const matched = findMatchingRule(cleanName, input.type, rules)
    if (matched) {
      resolvedCategoryId = matched.categoryId
      resolvedSubcategoryId = matched.subcategoryId
    }
  }

  const now = Date.now()
  const hasCategory = Boolean(resolvedCategoryId)

  const tx: Transaction = {
    id: makeTxId(),
    date: input.date,
    amountCents: input.amountCents,
    type: input.type,
    originalDescription: cleanName,
    customName: cleanName,
    note: input.note?.trim() || undefined,
    reimbursedCents:
      input.type === 'expense' &&
      input.reimbursedCents &&
      input.reimbursedCents > 0 &&
      input.reimbursedCents < input.amountCents
        ? input.reimbursedCents
        : undefined,
    categoryId: resolvedCategoryId,
    subcategoryId: resolvedSubcategoryId,
    status: hasCategory ? 'categorized' : 'uncategorized',
    source: 'manual',
    dedupKey: buildDedupKey(input.date, input.type, input.amountCents, cleanName),
    isRecurring: false,
    recurringPeriod: null,
    createdAt: now,
    updatedAt: now,
  }

  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: [...data.transactions, tx],
    })
    return tx
  }

  await database.transactions.add(tx)
  await session?.reloadFromDexie()
  return tx
}

export async function deleteTransaction(
  database: SpeseDatabase,
  id: string,
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: data.transactions.filter((t) => t.id !== id),
    })
    return
  }

  await database.transactions.delete(id)
  await session?.reloadFromDexie()
}

export async function assignCategoryToTransactions(
  database: SpeseDatabase,
  txIds: string[],
  categoryId: string,
  subcategoryId: string | null,
): Promise<void> {
  if (txIds.length === 0) return
  const now = Date.now()
  const session = getVaultSession(database)

  if (session?.isEncryptedActive()) {
    const idSet = new Set(txIds)
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: data.transactions.map((t) =>
        idSet.has(t.id)
          ? {
              ...t,
              categoryId,
              subcategoryId,
              status: 'categorized',
              updatedAt: now,
            }
          : t,
      ),
    })
    return
  }

  await database.transaction('rw', database.transactions, async () => {
    for (const id of txIds) {
      await database.transactions.update(id, {
        categoryId,
        subcategoryId,
        status: 'categorized',
        updatedAt: now,
      })
    }
  })
  await session?.reloadFromDexie()
}

export async function markTransactionsIgnored(
  database: SpeseDatabase,
  txIds: string[],
): Promise<void> {
  if (txIds.length === 0) return
  const now = Date.now()
  const session = getVaultSession(database)

  if (session?.isEncryptedActive()) {
    const idSet = new Set(txIds)
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: data.transactions.map((t) =>
        idSet.has(t.id) ? { ...t, status: 'ignored', updatedAt: now } : t,
      ),
    })
    return
  }

  await database.transaction('rw', database.transactions, async () => {
    for (const id of txIds) {
      await database.transactions.update(id, {
        status: 'ignored',
        updatedAt: now,
      })
    }
  })
  await session?.reloadFromDexie()
}

export async function restoreIgnoredTransaction(
  database: SpeseDatabase,
  tx: Transaction,
): Promise<void> {
  const nextStatus = tx.categoryId ? 'categorized' : 'uncategorized'
  const session = getVaultSession(database)

  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: data.transactions.map((t) =>
        t.id === tx.id ? { ...t, status: nextStatus, updatedAt: Date.now() } : t,
      ),
    })
    return
  }

  await database.transactions.update(tx.id, {
    status: nextStatus,
    updatedAt: Date.now(),
  })
  await session?.reloadFromDexie()
}

/**
 * Aggiorna il nome personalizzato (lasciando intatta originalDescription)
 * e, se il movimento è "Da categorizzare", riesegue le regole sul nuovo nome.
 */
export async function renameTransactionAndRematch(
  database: SpeseDatabase,
  txId: string,
  newCustomName: string,
  options: { note?: string } = {},
): Promise<{ matchedRule: Rule | null; updated: Transaction | undefined }> {
  const cleanName = newCustomName.trim()
  if (!cleanName) throw new Error('Il nome non può essere vuoto')

  let matchedRule: Rule | null = null
  const session = getVaultSession(database)

  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    let updatedTx: Transaction | undefined
    const nextTransactions = data.transactions.map((tx) => {
      if (tx.id !== txId) return tx
      const next: Transaction = {
        ...tx,
        customName: cleanName,
        updatedAt: Date.now(),
      }
      if (options.note !== undefined) {
        next.note = options.note.trim() || undefined
      }
      if (tx.status === 'uncategorized') {
        matchedRule = findMatchingRule(cleanName, tx.type, data.rules)
        if (matchedRule) {
          next.categoryId = matchedRule.categoryId
          next.subcategoryId = matchedRule.subcategoryId
          next.status = 'categorized'
        }
      }
      updatedTx = next
      return next
    })
    await session.commitEncryptedData({
      ...data,
      transactions: nextTransactions,
    })
    return { matchedRule, updated: updatedTx }
  }

  await database.transaction(
    'rw',
    database.transactions,
    database.rules,
    async () => {
      const tx = await database.transactions.get(txId)
      if (!tx) return

      const patch: Partial<Transaction> = {
        customName: cleanName,
        updatedAt: Date.now(),
      }
      if (options.note !== undefined) {
        patch.note = options.note.trim() || undefined
      }

      if (tx.status === 'uncategorized') {
        const rules = await database.rules.toArray()
        matchedRule = findMatchingRule(cleanName, tx.type, rules)
        if (matchedRule) {
          patch.categoryId = matchedRule.categoryId
          patch.subcategoryId = matchedRule.subcategoryId
          patch.status = 'categorized'
        }
      }

      await database.transactions.update(txId, patch)
    },
  )

  await session?.reloadFromDexie()
  const updated = await database.transactions.get(txId)
  return { matchedRule, updated }
}

export async function updateTransactionRecurring(
  database: SpeseDatabase,
  txId: string,
  isRecurring: boolean,
  recurringPeriod: RecurringPeriod | null,
): Promise<void> {
  const effectivePeriod = isRecurring ? (recurringPeriod ?? 'monthly') : null
  const now = Date.now()
  const session = getVaultSession(database)

  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: data.transactions.map((t) =>
        t.id === txId
          ? {
              ...t,
              isRecurring,
              recurringPeriod: effectivePeriod,
              updatedAt: now,
            }
          : t,
      ),
    })
    return
  }

  await database.transactions.update(txId, {
    isRecurring,
    recurringPeriod: effectivePeriod,
    updatedAt: now,
  })
  await session?.reloadFromDexie()
}

export async function updateTransactionSplit(
  database: SpeseDatabase,
  txId: string,
  params: { reimbursedCents?: number; splits?: TransactionSplit[] },
): Promise<void> {
  const now = Date.now()
  const cleanReimbursed =
    params.reimbursedCents && params.reimbursedCents > 0
      ? params.reimbursedCents
      : undefined
  const cleanSplits =
    params.splits && params.splits.length > 0 ? params.splits : undefined

  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: data.transactions.map((t) =>
        t.id === txId
          ? {
              ...t,
              reimbursedCents: cleanReimbursed,
              splits: cleanSplits,
              updatedAt: now,
            }
          : t,
      ),
    })
    return
  }

  await database.transactions.update(txId, {
    reimbursedCents: cleanReimbursed,
    splits: cleanSplits,
    updatedAt: now,
  })
  await session?.reloadFromDexie()
}

export async function dismissTransferPair(
  database: SpeseDatabase,
  txIds: string[],
): Promise<void> {
  if (txIds.length === 0) return
  const now = Date.now()
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const idSet = new Set(txIds)
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: data.transactions.map((t) =>
        idSet.has(t.id)
          ? { ...t, transferIgnoredDismissed: true, updatedAt: now }
          : t,
      ),
    })
    return
  }

  await database.transaction('rw', database.transactions, async () => {
    for (const id of txIds) {
      await database.transactions.update(id, {
        transferIgnoredDismissed: true,
        updatedAt: now,
      })
    }
  })
  await session?.reloadFromDexie()
}

export async function dismissReimbursementSuggestion(
  database: SpeseDatabase,
  txId: string,
): Promise<void> {
  const now = Date.now()
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      transactions: data.transactions.map((t) =>
        t.id === txId
          ? { ...t, reimbursementDismissed: true, updatedAt: now }
          : t,
      ),
    })
    return
  }

  await database.transactions.update(txId, {
    reimbursementDismissed: true,
    updatedAt: now,
  })
  await session?.reloadFromDexie()
}
