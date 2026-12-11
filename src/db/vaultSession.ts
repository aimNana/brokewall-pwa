import {
  base64ToBytes,
  bytesToBase64,
  createVerifyBlob,
  decryptJsonWithKey,
  deriveAesKey,
  encryptJsonWithKey,
  randomBytes,
  verifyKeyAgainstBlob,
} from '../utils/crypto'
import type { SpeseDatabase } from './database'
import { computePresetSyncPatch, ensureDatabaseSeeded } from './seed'
import type {
  AppSettings,
  Category,
  ImportBatch,
  ImportMapping,
  Rule,
  SavingsEntry,
  SecureVaultRecord,
  Transaction,
} from './types'

export type VaultStatus =
  | 'booting'
  | 'ready-unencrypted'
  | 'locked'
  | 'unlocked'

export interface VaultData {
  categories: Category[]
  transactions: Transaction[]
  rules: Rule[]
  importMappings: ImportMapping[]
  importBatches?: ImportBatch[]
  savingsEntries?: SavingsEntry[]
}

export interface VaultStateView {
  status: VaultStatus
  isEncrypted: boolean
  data: VaultData
  settings: AppSettings
  revision: number
}

const EMPTY_DATA: VaultData = {
  categories: [],
  transactions: [],
  rules: [],
  importMappings: [],
  importBatches: [],
  savingsEntries: [],
}

const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  chartType: 'doughnut',
  theme: 'dark',
  autoLockSeconds: 30,
  lastBackupAt: null,
  backupReminderSnoozedUntil: null,
  pinHash: null,
}

const sessionRegistry = new WeakMap<SpeseDatabase, VaultSession>()

export function getVaultSession(database: SpeseDatabase): VaultSession | undefined {
  return sessionRegistry.get(database)
}

export class VaultSession {
  readonly database: SpeseDatabase
  private status: VaultStatus = 'booting'
  private data: VaultData = EMPTY_DATA
  private settings: AppSettings = DEFAULT_SETTINGS
  private activeKey: CryptoKey | null = null
  private currentSaltBase64: string | null = null
  private verifyIvBase64: string | null = null
  private verifyCiphertextBase64: string | null = null
  private revision = 0
  private listeners = new Set<() => void>()
  private persistChain: Promise<void> = Promise.resolve()
  private snapshotCache: VaultStateView

  constructor(database: SpeseDatabase) {
    this.database = database
    sessionRegistry.set(database, this)
    this.snapshotCache = this.buildView()
  }

  private buildView(): VaultStateView {
    return {
      status: this.status,
      isEncrypted: this.status === 'locked' || this.status === 'unlocked',
      data: this.data,
      settings: this.settings,
      revision: this.revision,
    }
  }

  private emit() {
    this.revision++
    this.snapshotCache = this.buildView()
    for (const listener of this.listeners) {
      listener()
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): VaultStateView => this.snapshotCache

  isEncryptedActive(): boolean {
    return this.status === 'unlocked'
  }

  getUnlockedData(): VaultData {
    return this.data
  }

  async initialize(): Promise<void> {
    const vault = await this.database.secureVault.get('main')
    const settings = (await this.database.settings.get('app')) ?? DEFAULT_SETTINGS
    this.settings = { ...DEFAULT_SETTINGS, ...settings }

    if (vault) {
      await this.clearPlainTables()
      this.data = EMPTY_DATA
      this.activeKey = null
      this.currentSaltBase64 = vault.saltBase64
      this.verifyIvBase64 = vault.verifyIvBase64
      this.verifyCiphertextBase64 = vault.verifyCiphertextBase64
      this.status = 'locked'
      this.emit()
      return
    }

    await ensureDatabaseSeeded(this.database)
    await this.reloadFromDexie(false)
    this.status = 'ready-unencrypted'
    this.emit()
  }

  async reloadFromDexie(notify = true): Promise<void> {
    if (this.status === 'unlocked' || this.status === 'locked') return
    const [
      categories,
      transactions,
      rules,
      importMappings,
      importBatches,
      savingsEntries,
      settings,
    ] = await Promise.all([
      this.database.categories.orderBy('sortOrder').toArray(),
      this.database.transactions.toArray(),
      this.database.rules.orderBy('priority').toArray(),
      this.database.importMappings.orderBy('lastUsedAt').reverse().toArray(),
      this.database.importBatches.orderBy('importedAt').reverse().toArray(),
      this.database.savingsEntries.orderBy('date').reverse().toArray(),
      this.database.settings.get('app'),
    ])
    this.data = {
      categories,
      transactions,
      rules,
      importMappings,
      importBatches,
      savingsEntries,
    }
    if (settings) this.settings = { ...DEFAULT_SETTINGS, ...settings }
    if (notify) this.emit()
  }

  private async clearPlainTables(): Promise<void> {
    await this.database.transaction(
      'rw',
      [
        this.database.categories,
        this.database.transactions,
        this.database.rules,
        this.database.importMappings,
        this.database.importBatches,
        this.database.savingsEntries,
      ],
      async () => {
        await Promise.all([
          this.database.categories.clear(),
          this.database.transactions.clear(),
          this.database.rules.clear(),
          this.database.importMappings.clear(),
          this.database.importBatches.clear(),
          this.database.savingsEntries.clear(),
        ])
      },
    )
  }

  private enqueueEncryptedPersist(
    payload: VaultData,
    key: CryptoKey,
    saltBase64: string,
    verifyIvBase64: string,
    verifyCiphertextBase64: string,
  ): Promise<void> {
    this.persistChain = this.persistChain.then(async () => {
      const { ivBase64, ciphertextBase64 } = await encryptJsonWithKey(
        payload,
        key,
      )
      const record: SecureVaultRecord = {
        id: 'main',
        saltBase64,
        verifyIvBase64,
        verifyCiphertextBase64,
        ivBase64,
        ciphertextBase64,
        updatedAt: Date.now(),
      }
      await this.database.secureVault.put(record)
    })
    return this.persistChain
  }

  async commitEncryptedData(nextData: VaultData): Promise<void> {
    if (
      this.status !== 'unlocked' ||
      !this.activeKey ||
      !this.currentSaltBase64 ||
      !this.verifyIvBase64 ||
      !this.verifyCiphertextBase64
    ) {
      throw new Error('Archivio cifrato bloccato')
    }
    this.data = {
      ...nextData,
      importBatches: nextData.importBatches ?? [],
      savingsEntries: nextData.savingsEntries ?? [],
    }
    this.emit()
    await this.enqueueEncryptedPersist(
      this.data,
      this.activeKey,
      this.currentSaltBase64,
      this.verifyIvBase64,
      this.verifyCiphertextBase64,
    )
  }

  async enableEncryption(passphrase: string): Promise<void> {
    if (passphrase.trim().length < 4) {
      throw new Error('Usa almeno 4 caratteri per il PIN o la password.')
    }
    const salt = randomBytes(16)
    const saltBase64 = bytesToBase64(salt)
    const key = await deriveAesKey(passphrase, salt)
    const { verifyIvBase64, verifyCiphertextBase64 } =
      await createVerifyBlob(key)

    const snapshot: VaultData = {
      categories: [...this.data.categories],
      transactions: [...this.data.transactions],
      rules: [...this.data.rules],
      importMappings: [...this.data.importMappings],
      importBatches: [...(this.data.importBatches ?? [])],
      savingsEntries: [...(this.data.savingsEntries ?? [])],
    }

    await this.enqueueEncryptedPersist(
      snapshot,
      key,
      saltBase64,
      verifyIvBase64,
      verifyCiphertextBase64,
    )
    await this.clearPlainTables()

    this.activeKey = key
    this.currentSaltBase64 = saltBase64
    this.verifyIvBase64 = verifyIvBase64
    this.verifyCiphertextBase64 = verifyCiphertextBase64
    this.status = 'unlocked'
    this.emit()
  }

  async unlock(passphrase: string): Promise<void> {
    const vault = await this.database.secureVault.get('main')
    if (!vault) {
      throw new Error('Nessun archivio cifrato trovato.')
    }
    const salt = base64ToBytes(vault.saltBase64)
    const key = await deriveAesKey(passphrase, salt)
    const ok = await verifyKeyAgainstBlob(
      key,
      vault.verifyIvBase64,
      vault.verifyCiphertextBase64,
    )
    if (!ok) {
      throw new Error('PIN o password errati.')
    }

    const decrypted = await decryptJsonWithKey<VaultData>(
      vault.ivBase64,
      vault.ciphertextBase64,
      key,
    )

    const nextData: VaultData = {
      categories: decrypted.categories ?? [],
      transactions: decrypted.transactions ?? [],
      rules: decrypted.rules ?? [],
      importMappings: decrypted.importMappings ?? [],
      importBatches: decrypted.importBatches ?? [],
      savingsEntries: decrypted.savingsEntries ?? [],
    }

    const currentSettings =
      (await this.database.settings.get('app')) ?? this.settings
    const patch = computePresetSyncPatch(
      nextData.categories,
      nextData.rules,
      currentSettings,
    )

    if (patch.addedCategories.length > 0 || patch.addedRules.length > 0) {
      nextData.categories = [...nextData.categories, ...patch.addedCategories]
      nextData.rules = [...nextData.rules, ...patch.addedRules]
      await this.enqueueEncryptedPersist(
        nextData,
        key,
        vault.saltBase64,
        vault.verifyIvBase64,
        vault.verifyCiphertextBase64,
      )
    }

    if (patch.needsSettingsUpdate) {
      const updatedSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...currentSettings,
        appliedPresetCategoryIds: patch.nextAppliedCategoryIds,
        appliedPresetRuleKeys: patch.nextAppliedRuleKeys,
      }
      await this.database.settings.put(updatedSettings)
      this.settings = updatedSettings
    }

    this.activeKey = key
    this.currentSaltBase64 = vault.saltBase64
    this.verifyIvBase64 = vault.verifyIvBase64
    this.verifyCiphertextBase64 = vault.verifyCiphertextBase64
    this.data = nextData
    this.status = 'unlocked'
    this.emit()
  }

  lock(): void {
    if (this.status !== 'unlocked') return
    this.activeKey = null
    this.data = EMPTY_DATA
    this.status = 'locked'
    this.emit()
  }

  async verifyCurrentPassphrase(passphrase: string): Promise<void> {
    if (!this.currentSaltBase64 || !this.verifyIvBase64 || !this.verifyCiphertextBase64) {
      throw new Error('Archivio non cifrato.')
    }
    const key = await deriveAesKey(
      passphrase,
      base64ToBytes(this.currentSaltBase64),
    )
    const ok = await verifyKeyAgainstBlob(
      key,
      this.verifyIvBase64,
      this.verifyCiphertextBase64,
    )
    if (!ok) {
      throw new Error('PIN o password attuali errati.')
    }
  }

  async changePassphrase(
    currentPassphrase: string,
    newPassphrase: string,
  ): Promise<void> {
    if (newPassphrase.trim().length < 4) {
      throw new Error('Il nuovo PIN/password deve avere almeno 4 caratteri.')
    }
    await this.verifyCurrentPassphrase(currentPassphrase)

    const salt = randomBytes(16)
    const saltBase64 = bytesToBase64(salt)
    const newKey = await deriveAesKey(newPassphrase, salt)
    const { verifyIvBase64, verifyCiphertextBase64 } =
      await createVerifyBlob(newKey)

    await this.enqueueEncryptedPersist(
      this.data,
      newKey,
      saltBase64,
      verifyIvBase64,
      verifyCiphertextBase64,
    )

    this.activeKey = newKey
    this.currentSaltBase64 = saltBase64
    this.verifyIvBase64 = verifyIvBase64
    this.verifyCiphertextBase64 = verifyCiphertextBase64
    this.emit()
  }

  async disableEncryption(currentPassphrase: string): Promise<void> {
    await this.verifyCurrentPassphrase(currentPassphrase)
    const snapshot = this.data

    await this.database.transaction(
      'rw',
      [
        this.database.categories,
        this.database.transactions,
        this.database.rules,
        this.database.importMappings,
        this.database.importBatches,
        this.database.savingsEntries,
        this.database.secureVault,
      ],
      async () => {
        await this.database.categories.bulkPut(snapshot.categories)
        await this.database.transactions.bulkPut(snapshot.transactions)
        await this.database.rules.bulkPut(snapshot.rules)
        await this.database.importMappings.bulkPut(snapshot.importMappings)
        if ((snapshot.importBatches ?? []).length > 0) {
          await this.database.importBatches.bulkPut(snapshot.importBatches ?? [])
        }
        if ((snapshot.savingsEntries ?? []).length > 0) {
          await this.database.savingsEntries.bulkPut(snapshot.savingsEntries ?? [])
        }
        await this.database.secureVault.delete('main')
      },
    )

    this.activeKey = null
    this.currentSaltBase64 = null
    this.verifyIvBase64 = null
    this.verifyCiphertextBase64 = null
    this.status = 'ready-unencrypted'
    this.emit()
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<void> {
    const next: AppSettings = { ...this.settings, ...patch, id: 'app' }
    await this.database.settings.put(next)
    this.settings = next
    this.emit()
  }

  async replaceAllData(nextData: VaultData): Promise<void> {
    const normalized: VaultData = {
      ...nextData,
      importBatches: nextData.importBatches ?? [],
      savingsEntries: nextData.savingsEntries ?? [],
    }
    if (this.status === 'unlocked') {
      await this.commitEncryptedData(normalized)
      return
    }
    await this.database.transaction(
      'rw',
      [
        this.database.categories,
        this.database.transactions,
        this.database.rules,
        this.database.importMappings,
        this.database.importBatches,
        this.database.savingsEntries,
      ],
      async () => {
        await Promise.all([
          this.database.categories.clear(),
          this.database.transactions.clear(),
          this.database.rules.clear(),
          this.database.importMappings.clear(),
          this.database.importBatches.clear(),
          this.database.savingsEntries.clear(),
        ])
        await this.database.categories.bulkPut(normalized.categories)
        await this.database.transactions.bulkPut(normalized.transactions)
        await this.database.rules.bulkPut(normalized.rules)
        await this.database.importMappings.bulkPut(normalized.importMappings)
        if ((normalized.importBatches ?? []).length > 0) {
          await this.database.importBatches.bulkPut(normalized.importBatches ?? [])
        }
        if ((normalized.savingsEntries ?? []).length > 0) {
          await this.database.savingsEntries.bulkPut(normalized.savingsEntries ?? [])
        }
      },
    )
    await this.reloadFromDexie()
  }
}
