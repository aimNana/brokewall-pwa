import {
  doesRuleMatch,
  getPatternSpecificityScore,
  normalizeTextForRule,
} from '../utils/rulesEngine'
import type { SpeseDatabase } from './database'
import type { FlowKind, Rule } from './types'
import { getVaultSession } from './vaultSession'

function makeRuleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `rule-${crypto.randomUUID()}`
  }
  return `rule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export interface CreateRuleInput {
  pattern: string
  kind: FlowKind
  categoryId: string
  subcategoryId: string | null
  applyToPastUncategorized?: boolean
}

export async function createRule(
  database: SpeseDatabase,
  input: CreateRuleInput,
): Promise<{ rule: Rule; appliedCount: number }> {
  const cleanPattern = normalizeTextForRule(input.pattern, true)
  if (!cleanPattern) {
    throw new Error('Inserisci un testo valido per la regola')
  }

  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const existing = [...data.rules].sort((a, b) => a.priority - b.priority)
    const newScore = getPatternSpecificityScore(cleanPattern)
    let insertIndex = existing.findIndex(
      (r) => getPatternSpecificityScore(r.pattern) <= newScore,
    )
    if (insertIndex === -1) insertIndex = existing.length

    const createdRule: Rule = {
      id: makeRuleId(),
      pattern: cleanPattern,
      kind: input.kind,
      categoryId: input.categoryId,
      subcategoryId: input.subcategoryId,
      priority: insertIndex,
      enabled: true,
      isPreset: false,
    }

    const reordered = [
      ...existing.slice(0, insertIndex),
      createdRule,
      ...existing.slice(insertIndex),
    ].map((r, idx) => ({ ...r, priority: idx }))

    let appliedCount = 0
    const now = Date.now()
    const nextTransactions =
      input.applyToPastUncategorized === false
        ? data.transactions
        : data.transactions.map((tx) => {
            if (tx.status !== 'uncategorized' || tx.type !== createdRule.kind) {
              return tx
            }
            const textToCheck = `${tx.customName} ${tx.originalDescription}`
            if (!doesRuleMatch(textToCheck, createdRule.pattern)) return tx
            appliedCount++
            return {
              ...tx,
              categoryId: createdRule.categoryId,
              subcategoryId: createdRule.subcategoryId,
              status: 'categorized' as const,
              updatedAt: now,
            }
          })

    await session.commitEncryptedData({
      ...data,
      rules: reordered,
      transactions: nextTransactions,
    })

    return { rule: createdRule, appliedCount }
  }

  let createdRule!: Rule
  let appliedCount = 0

  await database.transaction(
    'rw',
    database.rules,
    database.transactions,
    async () => {
      const existing = await database.rules.orderBy('priority').toArray()
      const newScore = getPatternSpecificityScore(cleanPattern)

      let insertIndex = existing.findIndex(
        (r) => getPatternSpecificityScore(r.pattern) <= newScore,
      )
      if (insertIndex === -1) insertIndex = existing.length

      createdRule = {
        id: makeRuleId(),
        pattern: cleanPattern,
        kind: input.kind,
        categoryId: input.categoryId,
        subcategoryId: input.subcategoryId,
        priority: insertIndex,
        enabled: true,
        isPreset: false,
      }

      const reordered = [
        ...existing.slice(0, insertIndex),
        createdRule,
        ...existing.slice(insertIndex),
      ].map((r, idx) => ({ ...r, priority: idx }))

      await database.rules.bulkPut(reordered)

      if (input.applyToPastUncategorized !== false) {
        const uncategorized = await database.transactions
          .where('status')
          .equals('uncategorized')
          .toArray()

        const now = Date.now()
        for (const tx of uncategorized) {
          if (tx.type !== createdRule.kind) continue
          const textToCheck = `${tx.customName} ${tx.originalDescription}`
          if (doesRuleMatch(textToCheck, createdRule.pattern)) {
            await database.transactions.update(tx.id, {
              categoryId: createdRule.categoryId,
              subcategoryId: createdRule.subcategoryId,
              status: 'categorized',
              updatedAt: now,
            })
            appliedCount++
          }
        }
      }
    },
  )

  await session?.reloadFromDexie()
  return { rule: createdRule, appliedCount }
}

export async function updateRule(
  database: SpeseDatabase,
  id: string,
  patch: Partial<
    Pick<Rule, 'pattern' | 'kind' | 'categoryId' | 'subcategoryId' | 'enabled'>
  >,
): Promise<void> {
  const nextPatch = { ...patch }
  if (patch.pattern !== undefined) {
    const clean = normalizeTextForRule(patch.pattern, true)
    if (!clean) throw new Error('Il testo della regola non può essere vuoto')
    nextPatch.pattern = clean
  }

  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      rules: data.rules.map((r) => (r.id === id ? { ...r, ...nextPatch } : r)),
    })
    return
  }

  await database.rules.update(id, nextPatch)
  await session?.reloadFromDexie()
}

export async function deleteRule(
  database: SpeseDatabase,
  id: string,
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      rules: data.rules.filter((r) => r.id !== id),
    })
    return
  }

  await database.rules.delete(id)
  await session?.reloadFromDexie()
}

export async function moveRulePriority(
  database: SpeseDatabase,
  ruleId: string,
  direction: 'up' | 'down',
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const all = [...data.rules].sort((a, b) => a.priority - b.priority)
    const idx = all.findIndex((r) => r.id === ruleId)
    if (idx === -1) return
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= all.length) return
    const [moved] = all.splice(idx, 1)
    all.splice(swapIdx, 0, moved)
    await session.commitEncryptedData({
      ...data,
      rules: all.map((r, i) => ({ ...r, priority: i })),
    })
    return
  }

  await database.transaction('rw', database.rules, async () => {
    const all = await database.rules.orderBy('priority').toArray()
    const idx = all.findIndex((r) => r.id === ruleId)
    if (idx === -1) return

    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= all.length) return

    const copy = [...all]
    const [moved] = copy.splice(idx, 1)
    copy.splice(swapIdx, 0, moved)

    const updated = copy.map((r, i) => ({ ...r, priority: i }))
    await database.rules.bulkPut(updated)
  })
  await session?.reloadFromDexie()
}

export async function sortAllRulesBySpecificity(
  database: SpeseDatabase,
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const sorted = [...data.rules]
      .sort(
        (a, b) =>
          getPatternSpecificityScore(b.pattern) -
          getPatternSpecificityScore(a.pattern),
      )
      .map((r, i) => ({ ...r, priority: i }))
    await session.commitEncryptedData({ ...data, rules: sorted })
    return
  }

  await database.transaction('rw', database.rules, async () => {
    const all = await database.rules.toArray()
    const sorted = [...all]
      .sort(
        (a, b) =>
          getPatternSpecificityScore(b.pattern) -
          getPatternSpecificityScore(a.pattern),
      )
      .map((r, i) => ({ ...r, priority: i }))
    await database.rules.bulkPut(sorted)
  })
  await session?.reloadFromDexie()
}
