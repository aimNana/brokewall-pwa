import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SpeseDatabase } from '../database'
import {
  buildPresetCategories,
  buildPresetRules,
  computePresetSyncPatch,
  ensureDatabaseSeeded,
} from '../seed'
import type { AppSettings, Category, Rule } from '../types'

describe('Aggiornamento incrementale categorie e regole predefinite', () => {
  let testDb: SpeseDatabase

  beforeEach(() => {
    testDb = new SpeseDatabase(`test-seed-${Math.random().toString(36).slice(2)}`)
  })

  afterEach(async () => {
    await testDb.delete()
  })

  it('su DB esistente v1 aggiunge solo i nuovi preset futuri senza ripristinare quelli vecchi eliminati', () => {
    // Simula un utente v1 che ha eliminato "Vinted" (sub-shopping-vinted) e rinominato "Cibo"
    const v1Cats = buildPresetCategories()
      .filter((c) => c.id !== 'sub-shopping-vinted')
      .map((c) => (c.id === 'cat-cibo' ? { ...c, name: 'Ristorazione' } : c))
    const v1Rules = buildPresetRules()

    // Nuova versione futura del catalogo con una nuova macro + sottocategoria + regola inedita
    const v2CatalogCats: Category[] = [
      ...buildPresetCategories(),
      {
        id: 'cat-benessere-futuro',
        name: 'Benessere',
        kind: 'expense',
        parentId: null,
        color: '#14B8A6',
        sortOrder: 8,
        monthlyBudgetCents: null,
      },
      {
        id: 'sub-benessere-dentista',
        name: 'Dentista',
        kind: 'expense',
        parentId: 'cat-benessere-futuro',
        color: '#14B8A6',
        sortOrder: 0,
        monthlyBudgetCents: null,
      },
    ]
    const v2CatalogRules: Rule[] = [
      ...buildPresetRules(),
      {
        id: 'rule-preset-expense-dentista-futuro-new',
        pattern: 'dentista futuro',
        kind: 'expense',
        categoryId: 'cat-benessere-futuro',
        subcategoryId: 'sub-benessere-dentista',
        priority: 99,
        enabled: true,
        isPreset: true,
      },
    ]

    // Primo avvio dopo l'aggiornamento (settings ancora senza tracking v1)
    const patch1 = computePresetSyncPatch(
      v1Cats,
      v1Rules,
      undefined,
      v2CatalogCats,
      v2CatalogRules,
    )

    expect(patch1.addedCategories.map((c) => c.id)).toEqual([
      'cat-benessere-futuro',
      'sub-benessere-dentista',
    ])
    expect(patch1.addedRules.map((r) => r.pattern)).toEqual(['dentista futuro'])
    expect(patch1.addedCategories.some((c) => c.id === 'sub-shopping-vinted')).toBe(
      false,
    )

    // Se l'utente poi elimina "Salute", al riavvio successivo NON ricompare
    const afterUserDeleted = [...v1Cats]
    const settingsAfterPatch: AppSettings = {
      id: 'app',
      chartType: 'doughnut',
      lastBackupAt: null,
      pinHash: null,
      appliedPresetCategoryIds: patch1.nextAppliedCategoryIds,
      appliedPresetRuleKeys: patch1.nextAppliedRuleKeys,
    }
    const patch2 = computePresetSyncPatch(
      afterUserDeleted,
      [...v1Rules, ...patch1.addedRules],
      settingsAfterPatch,
      v2CatalogCats,
      v2CatalogRules,
    )

    expect(patch2.addedCategories).toHaveLength(0)
    expect(patch2.addedRules).toHaveLength(0)
  })

  it('su DB nuovo popola tutte le categorie e salva gli ID applicati su settings', async () => {
    await ensureDatabaseSeeded(testDb)

    const cats = await testDb.categories.toArray()
    const rules = await testDb.rules.toArray()
    const settings = await testDb.settings.get('app')

    expect(cats.length).toBe(buildPresetCategories().length)
    expect(rules.length).toBe(buildPresetRules().length)
    expect(settings?.appliedPresetCategoryIds).toHaveLength(
      buildPresetCategories().length,
    )
    expect(settings?.appliedPresetRuleKeys?.length).toBeGreaterThan(0)
  })
})
