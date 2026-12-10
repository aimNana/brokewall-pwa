import { describe, expect, it } from 'vitest'
import type { Transaction } from '../../db/types'
import { detectTransferPairs } from '../transferDetector'

describe('detectTransferPairs', () => {
  const makeTx = (partial: Partial<Transaction>): Transaction => ({
    id: Math.random().toString(36),
    date: '2026-12-09',
    amountCents: 20000,
    type: 'expense',
    originalDescription: 'Test',
    customName: 'Test',
    categoryId: null,
    subcategoryId: null,
    status: 'uncategorized',
    source: 'import',
    dedupKey: 'k',
    isRecurring: false,
    recurringPeriod: null,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  })

  it('rileva coppie uscita+entrata con stesso importo entro 3 giorni', () => {
    const exp = makeTx({
      id: 'exp-1',
      date: '2026-12-09',
      type: 'expense',
      amountCents: 20000,
      customName: 'Giroconto ricarica prepagata',
      importBatchId: 'batch-bank',
    })
    const inc = makeTx({
      id: 'inc-1',
      date: '2026-12-10',
      type: 'income',
      amountCents: 20000,
      customName: 'Ricarica ricevuta',
      importBatchId: 'batch-card',
    })
    const tooFar = makeTx({
      id: 'inc-2',
      date: '2026-12-20',
      type: 'income',
      amountCents: 5000,
    })
    const expFar = makeTx({
      id: 'exp-2',
      date: '2026-12-10',
      type: 'expense',
      amountCents: 5000,
    })

    const pairs = detectTransferPairs([exp, inc, tooFar, expFar])
    expect(pairs).toHaveLength(1)
    expect(pairs[0].expenseTx.id).toBe('exp-1')
    expect(pairs[0].incomeTx.id).toBe('inc-1')
    expect(pairs[0].daysApart).toBe(1)
  })

  it('esclude movimenti già ignorati o rifiutati dall utente', () => {
    const exp = makeTx({
      id: 'exp-1',
      type: 'expense',
      transferIgnoredDismissed: true,
    })
    const inc = makeTx({
      id: 'inc-1',
      type: 'income',
      transferIgnoredDismissed: true,
    })
    expect(detectTransferPairs([exp, inc])).toHaveLength(0)
  })
})
