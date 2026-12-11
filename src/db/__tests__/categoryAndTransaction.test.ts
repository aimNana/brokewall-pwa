import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createMacroCategory,
  createSubcategory,
  deleteCategoryAndUncategorize,
  moveSubcategory,
  updateMacroColor,
} from '../categoryService'
import { SpeseDatabase } from '../database'
import { buildPresetCategories } from '../seed'
import { createManualTransaction } from '../transactionService'

describe('Categorie e movimenti manuali su IndexedDB', () => {
  let testDb: SpeseDatabase

  beforeEach(async () => {
    testDb = new SpeseDatabase(`test-db-${Math.random().toString(36).slice(2)}`)
    await testDb.categories.bulkPut(buildPresetCategories())
  })

  afterEach(async () => {
    await testDb.delete()
  })

  it('semina tutte le macrocategorie e sottocategorie preimpostate', async () => {
    const all = await testDb.categories.orderBy('sortOrder').toArray()
    const expenseMacros = all.filter((c) => c.kind === 'expense' && c.parentId === null)
    const incomeMacros = all.filter((c) => c.kind === 'income' && c.parentId === null)
    expect(expenseMacros.map((c) => c.name)).toEqual([
      'Shopping',
      'Cibo',
      'Spesa',
      'Abbonamenti',
      'Bollette',
      'Altri',
      'Intrattenimento',
      'Viaggi',
    ])
    expect(incomeMacros.map((c) => c.name)).toEqual([
      'Stipendio',
      'Accrediti',
      'PayPal',
      'Rimborsi',
      'Altro',
      'Affitto',
    ])
  })

  it('propaga il cambio colore alle sottocategorie', async () => {
    await updateMacroColor(testDb, 'cat-cibo', '#123456')
    const sub = await testDb.categories.get('sub-cibo-justeat')
    expect(sub?.color).toBe('#123456')
  })

  it('sposta una sottocategoria aggiornando anche i movimenti esistenti', async () => {
    await createManualTransaction(testDb, {
      name: 'Ordine Just Eat',
      amountCents: 1850,
      type: 'expense',
      date: '2026-12-10',
      categoryId: 'cat-cibo',
      subcategoryId: 'sub-cibo-justeat',
    })

    await moveSubcategory(testDb, 'sub-cibo-justeat', 'cat-shopping')
    const movedSub = await testDb.categories.get('sub-cibo-justeat')
    const tx = (await testDb.transactions.toArray())[0]

    expect(movedSub?.parentId).toBe('cat-shopping')
    expect(tx.categoryId).toBe('cat-shopping')
  })

  it('sposta in Da categorizzare i movimenti se la macrocategoria viene eliminata', async () => {
    const customMacro = await createMacroCategory(testDb, {
      name: 'Tempo libero',
      kind: 'expense',
      color: '#EC4899',
    })
    const customSub = await createSubcategory(testDb, {
      name: 'Cinema',
      parentId: customMacro.id,
    })

    await createManualTransaction(testDb, {
      name: 'Biglietto cinema',
      amountCents: 1000,
      type: 'expense',
      date: '2026-12-10',
      categoryId: customMacro.id,
      subcategoryId: customSub.id,
    })

    const moved = await deleteCategoryAndUncategorize(testDb, customMacro.id)
    expect(moved).toBe(1)

    const tx = (await testDb.transactions.toArray())[0]
    expect(tx.status).toBe('uncategorized')
    expect(tx.categoryId).toBeNull()
    expect(tx.subcategoryId).toBeNull()
  })
})
