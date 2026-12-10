import { useSyncExternalStore } from 'react'
import { db } from './database'
import { VaultSession, type VaultStateView } from './vaultSession'

export const appVault = new VaultSession(db)

export function useVaultState(): VaultStateView {
  return useSyncExternalStore(appVault.subscribe, appVault.getSnapshot)
}
