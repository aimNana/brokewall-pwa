import { describe, expect, it } from 'vitest'
import type { Transaction } from '../../db/types'
import { groupSimilarUncategorized } from '../uncategorizedGrouping'

function makeTx(
  id: string,
  customName: string,
  amountCents: number,
  date: string,
  type: 'expense' | 'income' = 'expense',
): Transaction {
  return {
    id,
    date,
    amountCents,
    type,
    originalDescription: `Pag MAESTRO Carta 1234 ${date} esercente ${customName}`,
    customName,
    categoryId: null,
    subcategoryId: null,
    status: 'uncategorized',
    source: 'import',
    dedupKey: `${date}|${type}|${amountCents}|${id}`,
    isRecurring: false,
    recurringPeriod: null,
    createdAt: 1000,
    updatedAt: 1000,
  }
}

describe('groupSimilarUncategorized', () => {
  it('raggruppa movimenti simili entro 10 € di differenza e separa quelli fuori soglia', () => {
    const txs = [
      makeTx('1', 'VENPAY IVS', 100, '2026-09-20'),
      makeTx('2', 'VENPAY IVS', 130, '2026-09-21'),
      makeTx('3', 'VENPAY IVS', 300, '2026-09-22'),
      makeTx('4', 'VENPAY IVS', 3500, '2026-09-25'), // anomalia da 35 € (> 10 € rispetto a 1 €)
    ]

    const groups = groupSimilarUncategorized(txs)
    expect(groups).toHaveLength(2)

    const anomalyGroup = groups.find((g) => g.items.length === 1)
    const smallGroup = groups.find((g) => g.items.length === 3)

    expect(anomalyGroup?.items[0].amountCents).toBe(3500)
    expect(smallGroup?.totalCents).toBe(530)
    expect(smallGroup?.minAmountCents).toBe(100)
    expect(smallGroup?.maxAmountCents).toBe(300)
  })

  it('evita effetto catena oltre la soglia di 10 € e separa entrate da uscite', () => {
    const txs = [
      makeTx('a', 'COMMISSIONE', 100, '2026-09-01', 'expense'),
      makeTx('b', 'COMMISSIONE', 900, '2026-09-02', 'expense'),
      makeTx('c', 'COMMISSIONE', 1500, '2026-09-03', 'expense'), // 15€ - 1€ = 14€ > 10€
      makeTx('d', 'COMMISSIONE', 100, '2026-09-04', 'income'),
    ]

    const groups = groupSimilarUncategorized(txs)
    expect(groups).toHaveLength(3)
    expect(groups.find((g) => g.type === 'income')?.items).toHaveLength(1)
    expect(
      groups.find((g) => g.type === 'expense' && g.items.length === 2)
        ?.maxAmountCents,
    ).toBe(900)
  })
})
