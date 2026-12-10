import { describe, expect, it } from 'vitest'
import { buildPresetCategories } from '../../db/seed'
import type { Category, Transaction } from '../../db/types'
import { summarizeAnnual } from '../annualAggregation'

describe('summarizeAnnual', () => {
  const byId = new Map<string, Category>(
    buildPresetCategories().map((c) => [c.id, c]),
  )

  const makeTx = (partial: Partial<Transaction>): Transaction => ({
    id: Math.random().toString(36),
    date: '2026-01-10',
    amountCents: 1000,
    type: 'expense',
    originalDescription: 'Test',
    customName: 'Test',
    categoryId: 'cat-cibo',
    subcategoryId: 'sub-cibo-justeat',
    status: 'categorized',
    source: 'manual',
    dedupKey: 'k',
    isRecurring: false,
    recurringPeriod: null,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  })

  it('calcola totali mese per mese e media mensile sui mesi trascorsi dell anno corrente', () => {
    const txs: Transaction[] = [
      makeTx({ date: '2026-01-15', amountCents: 6000, categoryId: 'cat-cibo' }),
      makeTx({ date: '2026-03-20', amountCents: 12000, categoryId: 'cat-cibo' }),
      makeTx({
        date: '2026-03-28',
        amountCents: 200000,
        type: 'income',
        categoryId: 'inc-stipendio',
        subcategoryId: null,
      }),
      makeTx({ date: '2026-03-01', amountCents: 50000, status: 'ignored' }),
    ]

    // Simuliamo oggi a marzo 2026 -> elapsedMonths = 3
    const res = summarizeAnnual(txs, byId, 2026, '2026-03-31')

    expect(res.elapsedMonths).toBe(3)
    expect(res.months[0].expenseCents).toBe(6000)
    expect(res.months[2].expenseCents).toBe(12000)
    expect(res.months[2].incomeCents).toBe(200000)
    expect(res.totalExpenseCents).toBe(18000)
    expect(res.totalIncomeCents).toBe(200000)
    expect(res.balanceCents).toBe(182000)
    // 18000 / 3 mesi = 6000 centesimi/mese
    expect(res.expenseByCategory[0].monthlyAvgCents).toBe(6000)
  })

  it('usa sempre 12 mesi per gli anni passati', () => {
    const txs: Transaction[] = [
      makeTx({ date: '2025-11-10', amountCents: 12000, categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-amazon' }),
    ]

    const res = summarizeAnnual(txs, byId, 2025, '2026-12-10')
    expect(res.elapsedMonths).toBe(12)
    expect(res.expenseByCategory[0].monthlyAvgCents).toBe(1000)
  })
})
