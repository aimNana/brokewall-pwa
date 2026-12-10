import type { Transaction } from '../db/types'

export interface ReimbursementSuggestion {
  id: string
  incomeTx: Transaction
  expenseTx: Transaction
  daysAfter: number
}

function toUtcDays(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000)
}

export function findMatchingSplitExpenseForIncome(
  incomeDate: string,
  incomeAmountCents: number,
  incomeCategoryId: string | null,
  expensesWithReimbursement: Transaction[],
  maxDaysAfter = 14,
): { expense: Transaction; daysAfter: number } | null {
  if (incomeCategoryId === 'inc-stipendio') return null
  if (incomeAmountCents <= 0) return null

  const incDay = toUtcDays(incomeDate)
  let best: { expense: Transaction; daysAfter: number } | null = null

  for (const exp of expensesWithReimbursement) {
    const expected = exp.reimbursedCents ?? 0
    if (expected <= 0) continue
    if (incomeAmountCents > expected) continue

    const diff = incDay - toUtcDays(exp.date)
    if (diff < 0 || diff > maxDaysAfter) continue

    if (!best || diff < best.daysAfter) {
      best = { expense: exp, daysAfter: diff }
    }
  }

  return best
}

/**
 * Rileva entrate recenti che potrebbero essere rimborsi di una spesa divisa
 * (importo <= quota rimborsata attesa, entro 14 giorni dalla spesa).
 */
export function detectReimbursementSuggestions(
  transactions: Transaction[],
  maxDaysAfter = 14,
): ReimbursementSuggestion[] {
  const expensesWithReimbursement = transactions.filter(
    (t) =>
      t.type === 'expense' &&
      t.status !== 'ignored' &&
      (t.reimbursedCents ?? 0) > 0,
  )
  if (expensesWithReimbursement.length === 0) return []

  const remainingByExpense = new Map<string, number>()
  for (const e of expensesWithReimbursement) {
    remainingByExpense.set(e.id, e.reimbursedCents ?? 0)
  }

  const candidateIncomes = transactions
    .filter(
      (t) =>
        t.type === 'income' &&
        t.status !== 'ignored' &&
        !t.reimbursementDismissed &&
        t.categoryId !== 'inc-stipendio',
    )
    .sort((a, b) => a.date.localeCompare(b.date))

  const suggestions: ReimbursementSuggestion[] = []

  for (const inc of candidateIncomes) {
    const eligibleExpenses = expensesWithReimbursement.filter(
      (e) => (remainingByExpense.get(e.id) ?? 0) >= inc.amountCents,
    )
    const match = findMatchingSplitExpenseForIncome(
      inc.date,
      inc.amountCents,
      inc.categoryId,
      eligibleExpenses,
      maxDaysAfter,
    )
    if (match) {
      remainingByExpense.set(
        match.expense.id,
        (remainingByExpense.get(match.expense.id) ?? 0) - inc.amountCents,
      )
      suggestions.push({
        id: `${inc.id}__${match.expense.id}`,
        incomeTx: inc,
        expenseTx: match.expense,
        daysAfter: match.daysAfter,
      })
    }
  }

  return suggestions.sort((a, b) =>
    b.incomeTx.date.localeCompare(a.incomeTx.date),
  )
}
