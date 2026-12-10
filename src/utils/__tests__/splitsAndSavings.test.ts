import { describe, expect, it } from 'vitest'
import { buildPresetCategories } from '../../db/seed'
import type { Category, Transaction } from '../../db/types'
import { summarizePeriod } from '../aggregations'

describe('splits, quota rimborsata e % risparmio', () => {
  const byId = new Map<string, Category>(
    buildPresetCategories().map((c) => [c.id, c]),
  )

  const makeTx = (partial: Partial<Transaction>): Transaction => ({
    id: Math.random().toString(36),
    date: '2026-12-10',
    amountCents: 10000,
    type: 'expense',
    originalDescription: 'Test',
    customName: 'Test',
    categoryId: 'cat-cibo',
    subcategoryId: 'sub-cibo-ristoranti',
    status: 'categorized',
    source: 'manual',
    dedupKey: 'k',
    isRecurring: false,
    recurringPeriod: null,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  })

  it('sottrae la quota rimborsata e distribuisce gli split tra più categorie', () => {
    const dinner = makeTx({
      id: 'dinner',
      amountCents: 10000, // 100 €
      reimbursedCents: 7500, // 75 € rimborsati -> 25 € netti in Cibo
      categoryId: 'cat-cibo',
      subcategoryId: 'sub-cibo-ristoranti',
    })

    const supermarket = makeTx({
      id: 'super',
      amountCents: 8000, // 80 €: 20 € in Shopping + 60 € restano in Spesa
      categoryId: 'cat-spesa',
      subcategoryId: 'sub-spesa-coop',
      splits: [
        {
          id: 's1',
          categoryId: 'cat-shopping',
          subcategoryId: 'sub-shopping-altro',
          amountCents: 2000,
        },
      ],
    })

    const salary = makeTx({
      id: 'sal',
      type: 'income',
      amountCents: 210000, // 2.100 €
      categoryId: 'inc-stipendio',
      subcategoryId: null,
    })

    const summary = summarizePeriod([dinner, supermarket, salary], byId, {
      start: '2026-12-01',
      end: '2026-12-31',
      label: 'Dicembre 2026',
    })

    // Spese nette: 25 € + 80 € = 105 €
    expect(summary.totalExpenseCents).toBe(10500)
    expect(summary.totalIncomeCents).toBe(210000)
    // Risparmio: (2100 - 105) / 2100 = 95%
    expect(summary.savingsPercent).toBe(95)

    const spesa = summary.expenseByCategory.find((c) => c.id === 'cat-spesa')
    const cibo = summary.expenseByCategory.find((c) => c.id === 'cat-cibo')
    const shopping = summary.expenseByCategory.find(
      (c) => c.id === 'cat-shopping',
    )

    expect(spesa?.amountCents).toBe(6000)
    expect(cibo?.amountCents).toBe(2500)
    expect(shopping?.amountCents).toBe(2000)
  })
})
