import {
  decryptWithPassphrase,
  encryptWithPassphrase,
  type EncryptedEnvelope,
} from '../utils/crypto'
import type { ChartType } from './types'
import type { VaultData, VaultSession } from './vaultSession'

export interface PlainBackupFile {
  app: 'brokewall-pwa' | 'spese-pwa'
  version: 1
  exportedAt: string
  encrypted: false
  chartType?: ChartType
  data: VaultData
}

export type ParsedBackupFile =
  | { encrypted: true; envelope: EncryptedEnvelope }
  | { encrypted: false; backup: PlainBackupFile }

export function buildPlainBackupJson(
  data: VaultData,
  chartType: ChartType,
): string {
  const file: PlainBackupFile = {
    app: 'brokewall-pwa',
    version: 1,
    exportedAt: new Date().toISOString(),
    encrypted: false,
    chartType,
    data,
  }
  return JSON.stringify(file, null, 2)
}

export async function buildEncryptedBackupJson(
  data: VaultData,
  chartType: ChartType,
  passphrase: string,
): Promise<string> {
  if (passphrase.trim().length < 4) {
    throw new Error('Usa almeno 4 caratteri per la password del backup.')
  }
  const inner: PlainBackupFile = {
    app: 'brokewall-pwa',
    version: 1,
    exportedAt: new Date().toISOString(),
    encrypted: false,
    chartType,
    data,
  }
  const envelope = await encryptWithPassphrase(inner, passphrase)
  return JSON.stringify(envelope, null, 2)
}

export function parseBackupFileText(text: string): ParsedBackupFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Il file selezionato non è un backup JSON valido.')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Formato backup non riconosciuto.')
  }

  const obj = parsed as Record<string, unknown>
  if (obj.encrypted === true && typeof obj.ciphertextBase64 === 'string') {
    return {
      encrypted: true,
      envelope: obj as unknown as EncryptedEnvelope,
    }
  }

  if (
    (obj.app === 'brokewall-pwa' || obj.app === 'spese-pwa') &&
    obj.data &&
    typeof obj.data === 'object'
  ) {
    const data = obj.data as Record<string, unknown>
    if (
      Array.isArray(data.categories) &&
      Array.isArray(data.transactions) &&
      Array.isArray(data.rules)
    ) {
      return {
        encrypted: false,
        backup: {
          ...(obj as unknown as PlainBackupFile),
          data: {
            categories: data.categories as VaultData['categories'],
            transactions: data.transactions as VaultData['transactions'],
            rules: data.rules as VaultData['rules'],
            importMappings: Array.isArray(data.importMappings)
              ? (data.importMappings as VaultData['importMappings'])
              : [],
            importBatches: Array.isArray(data.importBatches)
              ? (data.importBatches as VaultData['importBatches'])
              : [],
            savingsEntries: Array.isArray(data.savingsEntries)
              ? (data.savingsEntries as VaultData['savingsEntries'])
              : [],
          },
        },
      }
    }
  }

  throw new Error('Questo file non sembra un backup di BrokeWall.')
}

export async function decryptBackupFile(
  envelope: EncryptedEnvelope,
  passphrase: string,
): Promise<PlainBackupFile> {
  const inner = await decryptWithPassphrase<PlainBackupFile>(
    envelope,
    passphrase,
  )
  if (
    (inner?.app !== 'brokewall-pwa' && inner?.app !== 'spese-pwa') ||
    !inner.data
  ) {
    throw new Error('Contenuto del backup non valido.')
  }
  return inner
}

export async function restoreBackupIntoSession(
  session: VaultSession,
  backup: PlainBackupFile,
): Promise<void> {
  await session.replaceAllData(backup.data)
  if (backup.chartType) {
    await session.updateSettings({ chartType: backup.chartType })
  }
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

export function shouldShowBackupReminder(
  lastBackupAt: number | null,
  snoozedUntil: number | null | undefined,
  transactionCount: number,
  nowMs = Date.now(),
): boolean {
  if (transactionCount === 0) return false
  if (snoozedUntil && nowMs < snoozedUntil) return false
  if (lastBackupAt === null) return true
  return nowMs - lastBackupAt >= THIRTY_DAYS_MS
}
