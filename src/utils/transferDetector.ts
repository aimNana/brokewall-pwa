import type { Transaction } from '../db/types'

export interface TransferPair {
  id: string
  expenseTx: Transaction
  incomeTx: Transaction
  amountCents: number
  daysApart: number
}

function toUtcDays(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000)
}

/**
 * Cerca coppie (uscita + entrata) con lo stesso importo esatto entro +-3 giorni,
 * non già ignorate e non già rifiutate dall'utente.
 */
export function detectTransferPairs(
  transactions: Transaction[],
  maxDaysApart = 3,
): TransferPair[] {
  const active = transactions.filter(
    (t) => t.status !== 'ignored' && !t.transferIgnoredDismissed,
  )

  const expenses = active.filter((t) => t.type === 'expense')
  const incomes = active.filter((t) => t.type === 'income')

  // Indicizza le entrate per importo per ricerca O(1)
  const incomesByAmount = new Map<number, Transaction[]>()
  for (const inc of incomes) {
    const list = incomesByAmount.get(inc.amountCents) ?? []
    list.push(inc)
    incomesByAmount.set(inc.amountCents, list)
  }

  const usedIncomeIds = new Set<string>()
  const pairs: TransferPair[] = []

  for (const exp of expenses) {
    const candidates = incomesByAmount.get(exp.amountCents)
    if (!candidates || candidates.length === 0) continue

    const expDay = toUtcDays(exp.date)
    let bestMatch: Transaction | null = null
    let bestDiff = Infinity

    for (const inc of candidates) {
      if (usedIncomeIds.has(inc.id)) continue
      // Evita di accoppiare due righe identiche dello stesso import se hanno esattamente la stessa descrizione
      if (
        exp.importBatchId &&
        exp.importBatchId === inc.importBatchId &&
        exp.originalDescription === inc.originalDescription
      ) {
        continue
      }

      const diff = Math.abs(expDay - toUtcDays(inc.date))
      if (diff <= maxDaysApart && diff < bestDiff) {
        bestDiff = diff
        bestMatch = inc
      }
    }

    if (bestMatch) {
      usedIncomeIds.add(bestMatch.id)
      pairs.push({
        id: `${exp.id}__${bestMatch.id}`,
        expenseTx: exp,
        incomeTx: bestMatch,
        amountCents: exp.amountCents,
        daysApart: bestDiff,
      })
    }
  }

  return pairs.sort((a, b) =>
    b.expenseTx.date.localeCompare(a.expenseTx.date),
  )
}
