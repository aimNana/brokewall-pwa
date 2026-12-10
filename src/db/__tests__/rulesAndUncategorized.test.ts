import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SpeseDatabase } from '../database'
import { createRule, moveRulePriority } from '../ruleService'
import { buildPresetCategories, buildPresetRules } from '../seed'
import {
  assignCategoryToTransactions,
  createManualTransaction,
  markTransactionsIgnored,
  renameTransactionAndRematch,
} from '../transactionService'

describe('Regole automatiche e gestione Da categorizzare', () => {
  let testDb: SpeseDatabase

  beforeEach(async () => {
    testDb = new SpeseDatabase(`test-rules-${Math.random().toString(36).slice(2)}`)
    await testDb.categories.bulkPut(buildPresetCategories())
    await testDb.rules.bulkPut(buildPresetRules())
  })

  afterEach(async () => {
    await testDb.delete()
  })

  it('assegna automaticamente la categoria su inserimento manuale se non forzata', async () => {
    const tx = await createManualTransaction(testDb, {
      name: 'Just Eat',
      amountCents: 1500,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })

    expect(tx.status).toBe('categorized')
    expect(tx.categoryId).toBe('cat-cibo')
    expect(tx.subcategoryId).toBe('sub-cibo-justeat')
  })

  it('manda in Da categorizzare i movimenti sconosciuti e li sistema alla creazione della regola', async () => {
    const unknown1 = await createManualTransaction(testDb, {
      name: 'ADDEBITO MYLOCALSTORE 4451',
      amountCents: 2000,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })
    const unknown2 = await createManualTransaction(testDb, {
      name: 'ADDEBITO MYLOCALSTORE 9982',
      amountCents: 3500,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })

    expect(unknown1.status).toBe('uncategorized')
    expect(unknown2.status).toBe('uncategorized')

    const { appliedCount } = await createRule(testDb, {
      pattern: 'mylocalstore',
      kind: 'expense',
      categoryId: 'cat-spesa',
      subcategoryId: 'sub-spesa-altro',
      applyToPastUncategorized: true,
    })

    expect(appliedCount).toBe(2)
    const updated1 = await testDb.transactions.get(unknown1.id)
    const updated2 = await testDb.transactions.get(unknown2.id)
    expect(updated1?.status).toBe('categorized')
    expect(updated1?.categoryId).toBe('cat-spesa')
    expect(updated2?.status).toBe('categorized')
  })

  it('rinomina preservando originalDescription e riesegue le regole', async () => {
    const unknown = await createManualTransaction(testDb, {
      name: 'ADDEBITO SCONOSCIUTO 77123',
      amountCents: 1299,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })
    expect(unknown.status).toBe('uncategorized')

    const { matchedRule, updated } = await renameTransactionAndRematch(
      testDb,
      unknown.id,
      'Netflix',
    )

    expect(matchedRule?.subcategoryId).toBe('sub-abb-netflix')
    expect(updated?.customName).toBe('Netflix')
    expect(updated?.originalDescription).toBe('ADDEBITO SCONOSCIUTO 77123')
    expect(updated?.status).toBe('categorized')
    expect(updated?.categoryId).toBe('cat-abbonamenti')
  })

  it('supporta assegnazione in blocco, ignora e riordinamento priorità regole', async () => {
    const a = await createManualTransaction(testDb, {
      name: 'Negozio Alfa 1',
      amountCents: 1000,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })
    const b = await createManualTransaction(testDb, {
      name: 'Negozio Alfa 2',
      amountCents: 1200,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })
    const giro = await createManualTransaction(testDb, {
      name: 'Ricarica carta interna',
      amountCents: 5000,
      type: 'expense',
      date: '2026-12-10',
      categoryId: null,
      subcategoryId: null,
    })

    await assignCategoryToTransactions(
      testDb,
      [a.id, b.id],
      'cat-shopping',
      'sub-shopping-altro',
    )
    await markTransactionsIgnored(testDb, [giro.id])

    expect((await testDb.transactions.get(a.id))?.status).toBe('categorized')
    expect((await testDb.transactions.get(b.id))?.subcategoryId).toBe(
      'sub-shopping-altro',
    )
    expect((await testDb.transactions.get(giro.id))?.status).toBe('ignored')

    const orderedBefore = await testDb.rules.orderBy('priority').toArray()
    const secondId = orderedBefore[1].id
    await moveRulePriority(testDb, secondId, 'up')
    const orderedAfter = await testDb.rules.orderBy('priority').toArray()
    expect(orderedAfter[0].id).toBe(secondId)
  })
})
