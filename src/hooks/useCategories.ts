import { useMemo } from 'react'
import { useVaultState } from '../db/appVault'
import type { Category, FlowKind } from '../db/types'

export function useCategories(kind?: FlowKind) {
  const vault = useVaultState()
  const all = vault.data.categories

  return useMemo(() => {
    const sortedAll = [...all].sort((a, b) => a.sortOrder - b.sortOrder)
    const filtered = kind ? sortedAll.filter((c) => c.kind === kind) : sortedAll
    const byId = new Map<string, Category>()
    const macros: Category[] = []
    const subsByParent = new Map<string, Category[]>()

    for (const c of sortedAll) {
      byId.set(c.id, c)
    }

    for (const c of filtered) {
      if (c.parentId === null) {
        macros.push(c)
      } else {
        const arr = subsByParent.get(c.parentId) ?? []
        arr.push(c)
        subsByParent.set(c.parentId, arr)
      }
    }

    return {
      categories: filtered,
      macros,
      subsByParent,
      byId,
      isLoading: vault.status === 'booting',
    }
  }, [all, kind, vault.status])
}
