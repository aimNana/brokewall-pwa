import { describe, expect, it } from 'vitest'
import { buildPresetCategories } from '../../db/seed'
import type { Category, Transaction } from '../../db/types'
import {
  compareWithPreviousPeriod,
  computeMonthlyBudgets,
  computeRecurringSummary,
} from '../extraAnalytics'
import type { PeriodState } from '../periods'

describe('extraAnalytics', () => {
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

  it('calcola avanzamento budget solo per categorie con budget impostato', () => {
    const macros = categories
      .filter((c) => c.kind === 'expense' && c.parentId === null)
      .map((c) =>
        c.id === 'cat-cibo' ? { ...c, monthlyBudgetCents: 10000 } : c,
      )

    const txs = [
      makeTx({ date: '2026-12-05', amountCents: 6000, categoryId: 'cat-cibo' }),
      makeTx({ date: '2026-12-08', amountCents: 5500, categoryId: 'cat-cibo' }),
      makeTx({ date: '2026-12-08', amountCents: 3000, categoryId: 'cat-shopping' }),
      makeTx({ date: '2026-11-08', amountCents: 9000, categoryId: 'cat-cibo' }),
    ]

    const result = computeMonthlyBudgets(txs, macros, '2026-12')
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      name: 'Cibo',
      budgetCents: 10000,
      spentCents: 11500,
      remainingCents: -1500,
      isOverBudget: true,
    })
  })

  it('separa spese fisse e variabili e stima costo mensile/annuale senza duplicare mesi passati', () => {
    const txs = [
      makeTx({
        date: '2026-11-09',
        customName: 'Netflix',
        amountCents: 1299,
        categoryId: 'cat-abbonamenti',
        isRecurring: true,
        recurringPeriod: 'monthly',
      }),
      makeTx({
        date: '2026-12-09',
        customName: 'Netflix',
        amountCents: 1299,
        categoryId: 'cat-abbonamenti',
        isRecurring: true,
        recurringPeriod: 'monthly',
      }),
      makeTx({
        date: '2026-12-02',
        customName: 'Assicurazione',
        amountCents: 24000,
        categoryId: 'cat-altri',
        isRecurring: true,
        recurringPeriod: 'yearly',
      }),
      makeTx({
        date: '2026-12-10',
        customName: 'Just Eat',
        amountCents: 1800,
        categoryId: 'cat-cibo',
        isRecurring: false,
      }),
    ]

    const summary = computeRecurringSummary(txs, byId, {
      start: '2026-12-01',
      end: '2026-12-31',
      label: 'Dicembre 2026',
    })

    expect(summary.periodFixedCents).toBe(1299 + 24000)
    expect(summary.periodVariableCents).toBe(1800)
    // Netflix (1299/m) + Assicurazione (24000/12 = 2000/m) = 3299/m
    expect(summary.totalMonthlyRecurringCents).toBe(3299)
    // Netflix (1299*12 = 15588) + Assicurazione (24000) = 39588/anno
    expect(summary.totalYearlyRecurringCents).toBe(39588)
  })

  it('confronta il periodo corrente con il precedente ordinando le categorie più cambiate', () => {
    const txs = [
      makeTx({ date: '2026-12-05', amountCents: 10000, categoryId: 'cat-shopping' }),
      makeTx({ date: '2026-11-05', amountCents: 2000, categoryId: 'cat-shopping' }),
      makeTx({ date: '2026-12-06', amountCents: 1500, categoryId: 'cat-cibo' }),
      makeTx({ date: '2026-11-06', amountCents: 4500, categoryId: 'cat-cibo' }),
    ]

    const period: PeriodState = {
      mode: 'month',
      anchorDate: '2026-12-10',
      customStart: '2026-12-01',
      customEnd: '2026-12-10',
    }

    const cmp = compareWithPreviousPeriod(txs, byId, period)
    expect(cmp.currentExpenseCents).toBe(11500)
    expect(cmp.previousExpenseCents).toBe(6500)
    expect(cmp.expenseDeltaCents).toBe(5000)
    expect(cmp.categoryDeltas.map((d) => d.name)).toEqual(['Shopping', 'Cibo'])
    expect(cmp.categoryDeltas[0].deltaCents).toBe(8000)
    expect(cmp.categoryDeltas[1].deltaCents).toBe(-3000)
  })
})
