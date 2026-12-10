import { describe, expect, it } from 'vitest'
import type { Transaction } from '../../db/types'
import { detectReimbursementSuggestions } from '../reimbursementDetector'

describe('detectReimbursementSuggestions', () => {
  const makeTx = (partial: Partial<Transaction>): Transaction => ({
    id: Math.random().toString(36),
    date: '2026-12-10',
    amountCents: 2500,
    type: 'income',
    originalDescription: 'Test',
    customName: 'Test',
    categoryId: 'inc-paypal',
    subcategoryId: null,
    status: 'categorized',
    source: 'import',
    dedupKey: 'k',
    isRecurring: false,
    recurringPeriod: null,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  })

  it('suggerisce fino al completamento della quota rimborsata attesa ed esclude lo stipendio', () => {
    const dinner = makeTx({
      id: 'dinner',
      date: '2026-12-06',
      type: 'expense',
      amountCents: 10000, // 100 €
      reimbursedCents: 7500, // 75 € attesi da 3 amici
      customName: 'Cena ristorante',
      categoryId: 'cat-cibo',
    })

    const friend1 = makeTx({
      id: 'f1',
      date: '2026-12-07',
      amountCents: 2500,
      customName: 'PayPal Marco',
    })
    const friend2 = makeTx({
      id: 'f2',
      date: '2026-12-08',
      amountCents: 2500,
      customName: 'Bonifico Luca',
    })
    const salary = makeTx({
      id: 'sal',
      date: '2026-12-09',
      amountCents: 5000,
      categoryId: 'inc-stipendio',
      customName: 'Stipendio',
    })
    const dismissed = makeTx({
      id: 'dis',
      date: '2026-12-09',
      amountCents: 2500,
      reimbursementDismissed: true,
    })

    const suggestions = detectReimbursementSuggestions([
      dinner,
      friend1,
      friend2,
      salary,
      dismissed,
    ])

    expect(suggestions).toHaveLength(2)
    expect(suggestions.map((s) => s.incomeTx.id).sort()).toEqual(['f1', 'f2'])
    expect(suggestions[0].expenseTx.id).toBe('dinner')
  })

  it('non suggerisce entrate superiori al rimborso atteso o oltre 14 giorni', () => {
    const dinner = makeTx({
      id: 'dinner',
      date: '2026-11-01',
      type: 'expense',
      amountCents: 4000,
      reimbursedCents: 2000,
    })
    const tooBig = makeTx({
      id: 'big',
      date: '2026-11-02',
      amountCents: 3000,
    })
    const tooLate = makeTx({
      id: 'late',
      date: '2026-11-25',
      amountCents: 2000,
    })

    expect(
      detectReimbursementSuggestions([dinner, tooBig, tooLate]),
    ).toHaveLength(0)
  })
})
