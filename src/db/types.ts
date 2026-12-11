export type FlowKind = 'expense' | 'income'

export type TransactionStatus = 'categorized' | 'uncategorized' | 'ignored'

export type TransactionSource = 'manual' | 'import'

export type RecurringPeriod = 'monthly' | 'yearly' | 'weekly'

export type ChartType = 'doughnut' | 'horizontalBar'

export type ThemePreference = 'dark' | 'light' | 'auto'

export interface TransactionSplit {
  id: string
  categoryId: string | null
  subcategoryId: string | null
  amountCents: number
}

export interface Category {
  id: string
  name: string
  kind: FlowKind
  parentId: string | null
  color: string
  sortOrder: number
  /** Campo predisposto per funzione extra Budget mensile (null = nessun budget). */
  monthlyBudgetCents: number | null
}

export interface Transaction {
  id: string
  /** Formato ISO locale YYYY-MM-DD */
  date: string
  /** Importo originale sempre positivo in centesimi interi (es. 123456 = 1.234,56 €) */
  amountCents: number
  type: FlowKind
  /** Descrizione originale immutabile (usata anche per evitare duplicati) */
  originalDescription: string
  /** Nome personalizzato mostrato in elenco e modificabile */
  customName: string
  note?: string
  categoryId: string | null
  subcategoryId: string | null
  status: TransactionStatus
  source: TransactionSource
  dedupKey: string
  /** ID del batch di importazione per poter annullare un file importato */
  importBatchId?: string
  /** Se true, la coppia di possibile trasferimento è stata confermata come normale */
  transferIgnoredDismissed?: boolean
  /** Se true, il suggerimento di possibile rimborso è stato scartato dall'utente */
  reimbursementDismissed?: boolean
  /** Quota rimborsata da altri (riduce la spesa netta effettiva) */
  reimbursedCents?: number
  /** Divisione parziale in altre categorie (la differenza resta nella categoria principale) */
  splits?: TransactionSplit[]
  /** Campi predisposti per funzione extra Spese ricorrenti */
  isRecurring: boolean
  recurringPeriod: RecurringPeriod | null
  createdAt: number
  updatedAt: number
}

export interface ImportBatch {
  id: string
  fileName: string
  profileName: string
  importedAt: number
  transactionCount: number
}

export type SavingsEntryKind = 'deposit' | 'withdrawal' | 'adjustment'

export interface SavingsEntry {
  id: string
  date: string
  /** Variazione firmata in centesimi (+ versa / - preleva / rettifica saldo) */
  deltaCents: number
  kind: SavingsEntryKind
  note: string
  createdAt: number
}

export interface Rule {
  id: string
  pattern: string
  kind: FlowKind
  categoryId: string
  subcategoryId: string | null
  priority: number
  enabled: boolean
  isPreset: boolean
}

export interface ImportMapping {
  id: string
  name: string
  /** Firma delle intestazioni colonna (normalizzate) per riconoscere il profilo */
  headerSignature?: string
  delimiter: ';' | ',' | '\t'
  encoding: 'utf-8' | 'windows-1252'
  skipRows: number
  dateCol: number
  descCol: number
  amountMode: 'single' | 'split'
  amountCol: number | null
  incomeCol: number | null
  expenseCol: number | null
  dateFormat: 'DD/MM/YYYY' | 'YYYY-MM-DD'
  lastUsedAt: number
}

export interface AppSettings {
  id: 'app'
  chartType: ChartType
  theme?: ThemePreference
  autoLockSeconds?: number | null
  lastBackupAt: number | null
  backupReminderSnoozedUntil?: number | null
  pinHash: string | null
  /** ID delle categorie predefinite già applicate su questo dispositivo (per aggiornamenti incrementali) */
  appliedPresetCategoryIds?: string[]
  /** Chiavi ("kind::pattern") delle regole predefinite già applicate */
  appliedPresetRuleKeys?: string[]
}

export interface SecureVaultRecord {
  id: 'main'
  saltBase64: string
  verifyIvBase64: string
  verifyCiphertextBase64: string
  ivBase64: string
  ciphertextBase64: string
  updatedAt: number
}
