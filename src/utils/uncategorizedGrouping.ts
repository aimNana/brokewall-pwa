import type { FlowKind, Transaction } from '../db/types'
import { getEffectiveAmountCents } from './aggregations'
import { normalizeTextForRule } from './rulesEngine'

export const DEFAULT_GROUP_AMOUNT_SPREAD_CENTS = 1000 // 10,00 €

export interface UncategorizedGroup {
  key: string
  displayName: string
  type: FlowKind
  items: Transaction[]
  totalCents: number
  minAmountCents: number
  maxAmountCents: number
  minDate: string
  maxDate: string
  latestCreatedAt: number
}

function getSimilarityKey(tx: Transaction): string {
  const base = (tx.customName || tx.originalDescription || '').trim()
  const norm = normalizeTextForRule(base, false)
  if (norm) return `${tx.type}::${norm}`
  const fallback = base.toLowerCase()
  return fallback ? `${tx.type}::raw:${fallback}` : `id::${tx.id}`
}

/**
 * Raggruppa visivamente movimenti "Da categorizzare" con descrizione simile
 * (stesso tipo + testo normalizzato) purché i loro importi restino entro
 * maxSpreadCents (default 10,00 €). Eventuali importi fuori soglia restano
 * separati per evidenziare anomalie da controllare singolarmente.
 */
export function groupSimilarUncategorized(
  transactions: Transaction[],
  maxSpreadCents = DEFAULT_GROUP_AMOUNT_SPREAD_CENTS,
): UncategorizedGroup[] {
  const buckets = new Map<string, Transaction[]>()

  for (const tx of transactions) {
    const key = getSimilarityKey(tx)
    const arr = buckets.get(key) ?? []
    arr.push(tx)
    buckets.set(key, arr)
  }

  const groups: UncategorizedGroup[] = []

  for (const [bucketKey, bucket] of buckets.entries()) {
    const byAmount = [...bucket].sort(
      (a, b) => getEffectiveAmountCents(a) - getEffectiveAmountCents(b),
    )

    const clusters: Transaction[][] = []
    let currentCluster: Transaction[] = []
    let clusterMinAmount = 0

    for (const tx of byAmount) {
      const amt = getEffectiveAmountCents(tx)
      if (currentCluster.length === 0) {
        currentCluster = [tx]
        clusterMinAmount = amt
      } else if (amt - clusterMinAmount <= maxSpreadCents) {
        currentCluster.push(tx)
      } else {
        clusters.push(currentCluster)
        currentCluster = [tx]
        clusterMinAmount = amt
      }
    }
    if (currentCluster.length > 0) {
      clusters.push(currentCluster)
    }

    clusters.forEach((cluster, idx) => {
      const sortedItems = [...cluster].sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
      )
      let totalCents = 0
      let minAmountCents = Number.POSITIVE_INFINITY
      let maxAmountCents = 0
      let minDate = sortedItems[0].date
      let maxDate = sortedItems[0].date
      let latestCreatedAt = sortedItems[0].createdAt

      for (const item of sortedItems) {
        const amt = getEffectiveAmountCents(item)
        totalCents += amt
        if (amt < minAmountCents) minAmountCents = amt
        if (amt > maxAmountCents) maxAmountCents = amt
        if (item.date < minDate) minDate = item.date
        if (item.date > maxDate) maxDate = item.date
        if (item.createdAt > latestCreatedAt) latestCreatedAt = item.createdAt
      }

      groups.push({
        key: `${bucketKey}::g${idx}`,
        displayName: sortedItems[0].customName || sortedItems[0].originalDescription,
        type: sortedItems[0].type,
        items: sortedItems,
        totalCents,
        minAmountCents,
        maxAmountCents,
        minDate,
        maxDate,
        latestCreatedAt,
      })
    })
  }

  return groups.sort(
    (a, b) =>
      b.maxDate.localeCompare(a.maxDate) ||
      b.latestCreatedAt - a.latestCreatedAt,
  )
}
