import type { Category, RecurringPeriod, Transaction } from '../db/types'
import {
  expandTransactionAllocations,
  getEffectiveAmountCents,
  summarizePeriod,
} from './aggregations'
import {
  getPeriodRange,
  shiftPeriod,
  type PeriodRange,
  type PeriodState,
} from './periods'
import { normalizeTextForRule } from './rulesEngine'

export interface CategoryBudgetProgress {
  categoryId: string
  name: string
  color: string
  budgetCents: number
  spentCents: number
  remainingCents: number
  percentUsed: number
  isOverBudget: boolean
}

export function computeMonthlyBudgets(
  transactions: Transaction[],
  expenseMacros: Category[],
  yearMonth: string, // YYYY-MM
): CategoryBudgetProgress[] {
  const budgeted = expenseMacros.filter(
    (m) => m.monthlyBudgetCents !== null && m.monthlyBudgetCents > 0,
  )
  if (budgeted.length === 0) return []

  const spentByMacro = new Map<string, number>()
  for (const tx of transactions) {
    if (
      tx.status === 'ignored' ||
      tx.type !== 'expense' ||
      !tx.date.startsWith(yearMonth)
    ) {
      continue
    }
    for (const alloc of expandTransactionAllocations(tx)) {
      if (!alloc.categoryId) continue
      spentByMacro.set(
        alloc.categoryId,
        (spentByMacro.get(alloc.categoryId) ?? 0) + alloc.amountCents,
      )
    }
  }

  return budgeted
    .map((m) => {
      const budgetCents = m.monthlyBudgetCents!
      const spentCents = spentByMacro.get(m.id) ?? 0
      const remainingCents = budgetCents - spentCents
      const percentUsed = (spentCents / budgetCents) * 100
      return {
        categoryId: m.id,
        name: m.name,
        color: m.color,
        budgetCents,
        spentCents,
        remainingCents,
        percentUsed,
        isOverBudget: spentCents > budgetCents,
      }
    })
    .sort((a, b) => b.percentUsed - a.percentUsed)
}

export interface RecurringItemSummary {
  tx: Transaction
  categoryName: string
  categoryColor: string
  period: RecurringPeriod
  monthlyCostCents: number
  yearlyCostCents: number
}

export interface RecurringSummary {
  periodFixedCents: number
  periodVariableCents: number
  totalMonthlyRecurringCents: number
  totalYearlyRecurringCents: number
  items: RecurringItemSummary[]
}

export function toMonthlyAndYearlyCents(
  amountCents: number,
  period: RecurringPeriod,
): { monthlyCostCents: number; yearlyCostCents: number } {
  if (period === 'yearly') {
    return {
      monthlyCostCents: Math.round(amountCents / 12),
      yearlyCostCents: amountCents,
    }
  }
  if (period === 'weekly') {
    return {
      monthlyCostCents: Math.round((amountCents * 52) / 12),
      yearlyCostCents: amountCents * 52,
    }
  }
  return {
    monthlyCostCents: amountCents,
    yearlyCostCents: amountCents * 12,
  }
}

export function computeRecurringSummary(
  transactions: Transaction[],
  categoriesById: Map<string, Category>,
  range: PeriodRange,
): RecurringSummary {
  let periodFixedCents = 0
  let periodVariableCents = 0

  for (const tx of transactions) {
    if (tx.status === 'ignored' || tx.type !== 'expense') continue
    if (tx.date >= range.start && tx.date <= range.end) {
      const net = getEffectiveAmountCents(tx)
      if (tx.isRecurring) periodFixedCents += net
      else periodVariableCents += net
    }
  }

  // Raggruppa le ricorrenti attive prendendo l'occorrenza più recente per nome+categoria
  const latestBySignature = new Map<string, Transaction>()
  const recurringTxs = [...transactions]
    .filter(
      (tx) =>
        tx.isRecurring && tx.type === 'expense' && tx.status !== 'ignored',
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)

  for (const tx of recurringTxs) {
    const sig = `${normalizeTextForRule(tx.customName || tx.originalDescription, true)}|${tx.categoryId ?? ''}`
    if (!latestBySignature.has(sig)) {
      latestBySignature.set(sig, tx)
    }
  }

  let totalMonthlyRecurringCents = 0
  let totalYearlyRecurringCents = 0

  const items: RecurringItemSummary[] = [...latestBySignature.values()].map(
    (tx) => {
      const period: RecurringPeriod = tx.recurringPeriod ?? 'monthly'
      const { monthlyCostCents, yearlyCostCents } = toMonthlyAndYearlyCents(
        tx.amountCents,
        period,
      )
      totalMonthlyRecurringCents += monthlyCostCents
      totalYearlyRecurringCents += yearlyCostCents

      const cat = tx.categoryId ? categoriesById.get(tx.categoryId) : null
      return {
        tx,
        categoryName: cat?.name ?? 'Senza categoria',
        categoryColor: cat?.color ?? '#64748B',
        period,
        monthlyCostCents,
        yearlyCostCents,
      }
    },
  )

  items.sort((a, b) => b.monthlyCostCents - a.monthlyCostCents)

  return {
    periodFixedCents,
    periodVariableCents,
    totalMonthlyRecurringCents,
    totalYearlyRecurringCents,
    items,
  }
}

export interface CategoryPeriodDelta {
  id: string
  name: string
  color: string
  currentCents: number
  previousCents: number
  deltaCents: number
  deltaPercent: number | null
}

export interface PeriodComparison {
  currentRange: PeriodRange
  previousRange: PeriodRange
  currentExpenseCents: number
  previousExpenseCents: number
  expenseDeltaCents: number
  currentIncomeCents: number
  previousIncomeCents: number
  incomeDeltaCents: number
  categoryDeltas: CategoryPeriodDelta[]
}

export function compareWithPreviousPeriod(
  transactions: Transaction[],
  categoriesById: Map<string, Category>,
  periodState: PeriodState,
): PeriodComparison {
  const currentRange = getPeriodRange(periodState)
  const previousRange = getPeriodRange(shiftPeriod(periodState, -1))

  const cur = summarizePeriod(transactions, categoriesById, currentRange)
  const prev = summarizePeriod(transactions, categoriesById, previousRange)

  const map = new Map<
    string,
    {
      id: string
      name: string
      color: string
      currentCents: number
      previousCents: number
    }
  >()

  for (const c of cur.expenseByCategory) {
    map.set(c.id, {
      id: c.id,
      name: c.name,
      color: c.color,
      currentCents: c.amountCents,
      previousCents: 0,
    })
  }

  for (const p of prev.expenseByCategory) {
    const existing = map.get(p.id)
    if (existing) {
      existing.previousCents = p.amountCents
    } else {
      map.set(p.id, {
        id: p.id,
        name: p.name,
        color: p.color,
        currentCents: 0,
        previousCents: p.amountCents,
      })
    }
  }

  const categoryDeltas: CategoryPeriodDelta[] = [...map.values()]
    .map((entry) => {
      const deltaCents = entry.currentCents - entry.previousCents
      const deltaPercent =
        entry.previousCents > 0
          ? (deltaCents / entry.previousCents) * 100
          : null
      return {
        ...entry,
        deltaCents,
        deltaPercent,
      }
    })
    .filter((d) => d.deltaCents !== 0)
    .sort((a, b) => Math.abs(b.deltaCents) - Math.abs(a.deltaCents))

  return {
    currentRange,
    previousRange,
    currentExpenseCents: cur.totalExpenseCents,
    previousExpenseCents: prev.totalExpenseCents,
    expenseDeltaCents: cur.totalExpenseCents - prev.totalExpenseCents,
    currentIncomeCents: cur.totalIncomeCents,
    previousIncomeCents: prev.totalIncomeCents,
    incomeDeltaCents: cur.totalIncomeCents - prev.totalIncomeCents,
    categoryDeltas,
  }
}
