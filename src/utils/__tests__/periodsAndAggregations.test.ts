import { describe, expect, it } from 'vitest'
import { buildPresetCategories } from '../../db/seed'
import type { Category, Transaction } from '../../db/types'
import { summarizePeriod } from '../aggregations'
import {
  getPeriodRange,
  shiftPeriod,
  type PeriodState,
} from '../periods'

describe('periods', () => {
  it('calcola correttamente settimana da lunedì a domenica anche a cavallo di mese', () => {
    // 2026-12-10 è giovedì -> settimana 7–13 dicembre 2026
    const state: PeriodState = {
      mode: 'week',
      anchorDate: '2026-12-10',
      customStart: '2026-12-01',
      customEnd: '2026-12-10',
    }
    expect(getPeriodRange(state)).toEqual({
      start: '2026-12-07',
      end: '2026-12-13',
      label: 'Settimana 7–13 dicembre 2026',
    })

    // Settimana precedente: 30 novembre – 6 dicembre 2026
    const prev = shiftPeriod(state, -1)
    expect(getPeriodRange(prev)).toEqual({
      start: '2026-11-30',
      end: '2026-12-06',
      label: 'Settimana 30 novembre – 6 dicembre 2026',
    })
  })

  it('calcola mese e spostamento avanti/indietro senza saltare febbraio', () => {
    const janEnd: PeriodState = {
      mode: 'month',
      anchorDate: '2026-01-31',
      customStart: '2026-01-01',
      customEnd: '2026-01-31',
    }
    const feb = shiftPeriod(janEnd, 1)
    expect(getPeriodRange(feb)).toEqual({
      start: '2026-02-01',
      end: '2026-02-28',
      label: 'Febbraio 2026',
    })
  })

  it('calcola anno e intervallo personalizzato anche se le date sono invertite', () => {
    const custom: PeriodState = {
      mode: 'custom',
      anchorDate: '2026-12-10',
      customStart: '2026-12-15',
      customEnd: '2026-12-01',
    }
    expect(getPeriodRange(custom)).toEqual({
      start: '2026-12-01',
      end: '2026-12-15',
      label: '1–15 dicembre 2026',
    })
  })
})

describe('summarizePeriod', () => {
  const categories = buildPresetCategories()
  const byId = new Map<string, Category>(categories.map((c) => [c.id, c]))

  const makeTx = (partial: Partial<Transaction>): Transaction => ({
    id: Math.random().toString(36),
    date: '2026-12-10',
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

  it('ordina le macrocategorie per spesa decrescente, esclude ignorati e calcola percentuali', () => {
    const txs: Transaction[] = [
      makeTx({ amountCents: 3000, categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-justeat' }),
      makeTx({ amountCents: 10000, categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-amazon' }),
      makeTx({ amountCents: 2000, categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-deliveroo' }),
      makeTx({ amountCents: 50000, status: 'ignored' }),
      makeTx({ amountCents: 200000, type: 'income', categoryId: 'inc-stipendio', subcategoryId: null }),
      makeTx({ date: '2026-11-15', amountCents: 9999 }), // fuori periodo
    ]

    const summary = summarizePeriod(txs, byId, {
      start: '2026-12-01',
      end: '2026-12-31',
      label: 'Dicembre 2026',
    })

    expect(summary.totalExpenseCents).toBe(15000)
    expect(summary.totalIncomeCents).toBe(200000)
    expect(summary.balanceCents).toBe(185000)

    expect(summary.expenseByCategory.map((c) => c.name)).toEqual([
      'Shopping',
      'Cibo',
    ])
    expect(summary.expenseByCategory[0].amountCents).toBe(10000)
    expect(summary.expenseByCategory[0].percentage).toBeCloseTo(66.666, 1)
    expect(summary.expenseByCategory[1].subcategories.map((s) => s.name)).toEqual([
      'Just Eat',
      'Deliveroo',
    ])
  })
})
