import type { Category, Transaction } from '../db/types'
import {
  getEffectiveAmountCents,
  summarizePeriod,
  type CategoryBreakdown,
} from './aggregations'

const MONTHS_SHORT = [
  'Gen',
  'Feb',
  'Mar',
  'Apr',
  'Mag',
  'Giu',
  'Lug',
  'Ago',
  'Set',
  'Ott',
  'Nov',
  'Dic',
]

const MONTHS_LONG = [
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre',
]

export interface MonthlyTotal {
  monthIndex: number // 0..11
  shortName: string
  longName: string
  expenseCents: number
  incomeCents: number
  balanceCents: number
}

export interface AnnualCategoryBreakdown extends CategoryBreakdown {
  monthlyAvgCents: number
  subcategories: (CategoryBreakdown['subcategories'][number] & {
    monthlyAvgCents: number
  })[]
}

export interface AnnualSummary {
  year: number
  elapsedMonths: number
  months: MonthlyTotal[]
  totalExpenseCents: number
  totalIncomeCents: number
  balanceCents: number
  expenseByCategory: AnnualCategoryBreakdown[]
  incomeByCategory: AnnualCategoryBreakdown[]
}

export function getElapsedMonthsForYear(year: number, todayIso: string): number {
  const [curYear, curMonth] = todayIso.split('-').map(Number)
  if (!curYear || !curMonth) return 12
  if (year === curYear) return Math.max(1, Math.min(12, curMonth))
  return 12
}

export function summarizeAnnual(
  allTransactions: Transaction[],
  categoriesById: Map<string, Category>,
  year: number,
  todayIso: string,
): AnnualSummary {
  const start = `${year}-01-01`
  const end = `${year}-12-31`

  const months: MonthlyTotal[] = MONTHS_LONG.map((longName, idx) => ({
    monthIndex: idx,
    shortName: MONTHS_SHORT[idx],
    longName,
    expenseCents: 0,
    incomeCents: 0,
    balanceCents: 0,
  }))

  for (const tx of allTransactions) {
    if (tx.status === 'ignored') continue
    if (tx.date < start || tx.date > end) continue
    const monthNum = Number(tx.date.slice(5, 7))
    if (monthNum < 1 || monthNum > 12) continue
    const bucket = months[monthNum - 1]
    const net = getEffectiveAmountCents(tx)
    if (tx.type === 'expense') bucket.expenseCents += net
    else bucket.incomeCents += net
  }

  for (const m of months) {
    m.balanceCents = m.incomeCents - m.expenseCents
  }

  const periodSummary = summarizePeriod(allTransactions, categoriesById, {
    start,
    end,
    label: `Anno ${year}`,
  })

  const elapsedMonths = getElapsedMonthsForYear(year, todayIso)

  const enrich = (list: CategoryBreakdown[]): AnnualCategoryBreakdown[] =>
    list.map((cat) => ({
      ...cat,
      monthlyAvgCents: Math.round(cat.amountCents / elapsedMonths),
      subcategories: cat.subcategories.map((sub) => ({
        ...sub,
        monthlyAvgCents: Math.round(sub.amountCents / elapsedMonths),
      })),
    }))

  return {
    year,
    elapsedMonths,
    months,
    totalExpenseCents: periodSummary.totalExpenseCents,
    totalIncomeCents: periodSummary.totalIncomeCents,
    balanceCents: periodSummary.balanceCents,
    expenseByCategory: enrich(periodSummary.expenseByCategory),
    incomeByCategory: enrich(periodSummary.incomeByCategory),
  }
}
