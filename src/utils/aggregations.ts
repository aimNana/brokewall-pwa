import type { Category, FlowKind, Transaction } from '../db/types'
import type { PeriodRange } from './periods'

export const UNCATEGORIZED_BUCKET_ID = '__uncategorized__'
export const NO_SUBCATEGORY_BUCKET_ID = '__direct__'

export interface SubcategoryBreakdown {
  id: string
  name: string
  amountCents: number
  percentageOfMacro: number
  percentageOfTotal: number
  transactionCount: number
}

export interface CategoryBreakdown {
  id: string
  name: string
  color: string
  amountCents: number
  percentage: number
  transactionCount: number
  isUncategorized: boolean
  subcategories: SubcategoryBreakdown[]
}

export interface PeriodSummary {
  transactionsInPeriod: Transaction[]
  totalExpenseCents: number
  totalIncomeCents: number
  balanceCents: number
  savingsPercent: number | null
  expenseByCategory: CategoryBreakdown[]
  incomeByCategory: CategoryBreakdown[]
}

export function getEffectiveAmountCents(tx: Transaction): number {
  const reimbursed = tx.reimbursedCents ?? 0
  return Math.max(0, tx.amountCents - reimbursed)
}

export interface TransactionAllocation {
  categoryId: string | null
  subcategoryId: string | null
  amountCents: number
}

export function expandTransactionAllocations(
  tx: Transaction,
): TransactionAllocation[] {
  const net = getEffectiveAmountCents(tx)
  if (net <= 0) return []

  if (!tx.splits || tx.splits.length === 0) {
    return [
      {
        categoryId: tx.categoryId,
        subcategoryId: tx.subcategoryId,
        amountCents: net,
      },
    ]
  }

  const allocations: TransactionAllocation[] = []
  let assignedSum = 0

  for (const s of tx.splits) {
    if (s.amountCents <= 0) continue
    const clamped = Math.min(s.amountCents, Math.max(0, net - assignedSum))
    if (clamped <= 0) break
    allocations.push({
      categoryId: s.categoryId,
      subcategoryId: s.subcategoryId,
      amountCents: clamped,
    })
    assignedSum += clamped
  }

  const remainder = net - assignedSum
  if (remainder > 0) {
    allocations.push({
      categoryId: tx.categoryId,
      subcategoryId: tx.subcategoryId,
      amountCents: remainder,
    })
  }

  return allocations
}

function buildBreakdownForKind(
  txs: Transaction[],
  kind: FlowKind,
  categoriesById: Map<string, Category>,
): { totalCents: number; breakdown: CategoryBreakdown[] } {
  const filtered = txs.filter((t) => t.type === kind)
  let totalCents = 0

  const macroMap = new Map<
    string,
    {
      id: string
      name: string
      color: string
      amountCents: number
      txIds: Set<string>
      isUncategorized: boolean
      subs: Map<
        string,
        { id: string; name: string; amountCents: number; txIds: Set<string> }
      >
    }
  >()

  for (const tx of filtered) {
    const allocations = expandTransactionAllocations(tx)
    for (const alloc of allocations) {
      totalCents += alloc.amountCents
      const macro = alloc.categoryId
        ? categoriesById.get(alloc.categoryId)
        : null
      const macroKey = macro ? macro.id : UNCATEGORIZED_BUCKET_ID

      let macroBucket = macroMap.get(macroKey)
      if (!macroBucket) {
        macroBucket = {
          id: macroKey,
          name: macro ? macro.name : 'Da categorizzare',
          color: macro ? macro.color : '#F59E0B',
          amountCents: 0,
          txIds: new Set(),
          isUncategorized: !macro,
          subs: new Map(),
        }
        macroMap.set(macroKey, macroBucket)
      }

      macroBucket.amountCents += alloc.amountCents
      macroBucket.txIds.add(tx.id)

      if (macro) {
        const sub = alloc.subcategoryId
          ? categoriesById.get(alloc.subcategoryId)
          : null
        const subKey = sub ? sub.id : NO_SUBCATEGORY_BUCKET_ID
        let subBucket = macroBucket.subs.get(subKey)
        if (!subBucket) {
          subBucket = {
            id: subKey,
            name: sub ? sub.name : 'Generale',
            amountCents: 0,
            txIds: new Set(),
          }
          macroBucket.subs.set(subKey, subBucket)
        }
        subBucket.amountCents += alloc.amountCents
        subBucket.txIds.add(tx.id)
      }
    }
  }

  const breakdown: CategoryBreakdown[] = [...macroMap.values()]
    .sort((a, b) => b.amountCents - a.amountCents)
    .map((m) => {
      const percentage = totalCents > 0 ? (m.amountCents / totalCents) * 100 : 0
      const subcategories: SubcategoryBreakdown[] = [...m.subs.values()]
        .sort((a, b) => b.amountCents - a.amountCents)
        .map((s) => ({
          id: s.id,
          name: s.name,
          amountCents: s.amountCents,
          percentageOfMacro:
            m.amountCents > 0 ? (s.amountCents / m.amountCents) * 100 : 0,
          percentageOfTotal:
            totalCents > 0 ? (s.amountCents / totalCents) * 100 : 0,
          transactionCount: s.txIds.size,
        }))

      return {
        id: m.id,
        name: m.name,
        color: m.color,
        amountCents: m.amountCents,
        percentage,
        transactionCount: m.txIds.size,
        isUncategorized: m.isUncategorized,
        subcategories,
      }
    })

  return { totalCents, breakdown }
}

export function summarizePeriod(
  allTransactions: Transaction[],
  categoriesById: Map<string, Category>,
  range: PeriodRange,
): PeriodSummary {
  const inPeriod = allTransactions.filter(
    (tx) =>
      tx.status !== 'ignored' &&
      tx.date >= range.start &&
      tx.date <= range.end,
  )

  const expenses = buildBreakdownForKind(inPeriod, 'expense', categoriesById)
  const incomes = buildBreakdownForKind(inPeriod, 'income', categoriesById)
  const balanceCents = incomes.totalCents - expenses.totalCents
  const savingsPercent =
    incomes.totalCents > 0
      ? Math.round((balanceCents / incomes.totalCents) * 100)
      : null

  return {
    transactionsInPeriod: inPeriod,
    totalExpenseCents: expenses.totalCents,
    totalIncomeCents: incomes.totalCents,
    balanceCents,
    savingsPercent,
    expenseByCategory: expenses.breakdown,
    incomeByCategory: incomes.breakdown,
  }
}

export function formatItalianPercent(value: number): string {
  return `${value.toFixed(1).replace('.', ',')}%`
}

export function formatSplitSummaryText(
  tx: Transaction,
  categoriesById: Map<string, Category>,
  formatCents: (cents: number) => string,
): string | null {
  const parts: string[] = []
  if (tx.reimbursedCents && tx.reimbursedCents > 0) {
    parts.push(`Rimborso: ${formatCents(tx.reimbursedCents)}`)
  }
  if (tx.splits && tx.splits.length > 0) {
    const splitTexts = tx.splits.map((s) => {
      const m = s.categoryId ? categoriesById.get(s.categoryId) : null
      return `${formatCents(s.amountCents)} ${m?.name ?? 'Altro'}`
    })
    parts.push(`Divisa: ${splitTexts.join(', ')}`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}
