import { useMemo } from 'react'
import { useVaultState } from '../db/appVault'

export function useRules() {
  const vault = useVaultState()
  const rules = useMemo(
    () => [...vault.data.rules].sort((a, b) => a.priority - b.priority),
    [vault.data.rules],
  )
  return {
    rules,
    isLoading: vault.status === 'booting',
  }
}
