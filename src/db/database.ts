import Dexie, { type Table } from 'dexie'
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

export class SpeseDatabase extends Dexie {
  categories!: Table<Category, string>
  transactions!: Table<Transaction, string>
  rules!: Table<Rule, string>
  importMappings!: Table<ImportMapping, string>
  importBatches!: Table<ImportBatch, string>
  savingsEntries!: Table<SavingsEntry, string>
  settings!: Table<AppSettings, string>
  secureVault!: Table<SecureVaultRecord, string>

  constructor(name = 'spese-pwa-db') {
    super(name)
    this.version(1).stores({
      categories: 'id, kind, parentId, sortOrder, [kind+parentId]',
      transactions:
        'id, date, type, status, categoryId, subcategoryId, dedupKey, [date+type], [status+date], createdAt',
      rules: 'id, kind, priority, enabled',
      importMappings: 'id, lastUsedAt',
      settings: 'id',
    })
    this.version(2).stores({
      categories: 'id, kind, parentId, sortOrder, [kind+parentId]',
      transactions:
        'id, date, type, status, categoryId, subcategoryId, dedupKey, [date+type], [status+date], createdAt',
      rules: 'id, kind, priority, enabled',
      importMappings: 'id, lastUsedAt',
      settings: 'id',
      secureVault: 'id',
    })
    this.version(3).stores({
      categories: 'id, kind, parentId, sortOrder, [kind+parentId]',
      transactions:
        'id, date, type, status, categoryId, subcategoryId, dedupKey, importBatchId, [date+type], [status+date], createdAt',
      rules: 'id, kind, priority, enabled',
      importMappings: 'id, lastUsedAt',
      importBatches: 'id, importedAt',
      settings: 'id',
      secureVault: 'id',
    })
    this.version(4).stores({
      categories: 'id, kind, parentId, sortOrder, [kind+parentId]',
      transactions:
        'id, date, type, status, categoryId, subcategoryId, dedupKey, importBatchId, [date+type], [status+date], createdAt',
      rules: 'id, kind, priority, enabled',
      importMappings: 'id, lastUsedAt',
      importBatches: 'id, importedAt',
      savingsEntries: 'id, date, createdAt',
      settings: 'id',
      secureVault: 'id',
    })
  }
}

export const db = new SpeseDatabase()
