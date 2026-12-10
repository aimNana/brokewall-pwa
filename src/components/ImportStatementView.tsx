import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckSquare,
  Download,
  EyeOff,
  FileSpreadsheet,
  FileText,
  History,
  RotateCcw,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useVaultState } from '../db/appVault'
import { db } from '../db/database'
import {
  buildHeaderSignature,
  commitImportedRows,
  deleteImportMapping,
  findMatchingMappingForRows,
  getExistingDedupCounts,
  getSavedImportMappings,
  saveImportMapping,
  undoImportBatch,
} from '../db/importService'
import type { Category, FlowKind, ImportMapping } from '../db/types'
import { useCategories } from '../hooks/useCategories'
import { useRules } from '../hooks/useRules'
import { parseExcelBuffer, parsePdfBuffer } from '../utils/excelAndPdfImport'
import { formatCurrencyCents, formatShortItalianDate } from '../utils/format'
import { findMatchingSplitExpenseForIncome } from '../utils/reimbursementDetector'
import { normalizeTextForRule } from '../utils/rulesEngine'
import {
  SAMPLE_BANK_SPLIT_CSV,
  SAMPLE_PREPAID_CSV,
} from '../utils/sampleItalianCsv'
import {
  buildPreviewRows,
  guessColumnMapping,
  parseCsvBuffer,
  type ParsedPreviewRow,
  type RawTableData,
} from '../utils/statementParser'

interface ImportStatementViewProps {
  onImportDone: (targetTab: 'home' | 'movements') => void
}

export function ImportStatementView({
  onImportDone,
}: ImportStatementViewProps) {
  const { macros, subsByParent, byId } = useCategories()
  const { rules } = useRules()
  const vault = useVaultState()
  const importBatches = useMemo(
    () =>
      [...(vault.data.importBatches ?? [])].sort(
        (a, b) => b.importedAt - a.importedAt,
      ),
    [vault.data.importBatches],
  )
  const splitExpensesInDb = useMemo(
    () =>
      vault.data.transactions.filter(
        (t) =>
          t.type === 'expense' &&
          t.status !== 'ignored' &&
          (t.reimbursedCents ?? 0) > 0,
      ),
    [vault.data.transactions],
  )
  const [undoToast, setUndoToast] = useState<string | null>(null)

  const [step, setStep] = useState<'upload' | 'mapping' | 'preview' | 'done'>(
    'upload',
  )
  const [fileName, setFileName] = useState('')
  const [rawData, setRawData] = useState<RawTableData | null>(null)

  // Configurazione mappatura
  const [skipRows, setSkipRows] = useState(0)
  const [dateCol, setDateCol] = useState(0)
  const [descCol, setDescCol] = useState(1)
  const [amountMode, setAmountMode] = useState<'single' | 'split'>('single')
  const [amountCol, setAmountCol] = useState(2)
  const [incomeCol, setIncomeCol] = useState(2)
  const [expenseCol, setExpenseCol] = useState(3)
  const [dateFormat, setDateFormat] = useState<'DD/MM/YYYY' | 'YYYY-MM-DD'>(
    'DD/MM/YYYY',
  )
  const [savedMappings, setSavedMappings] = useState<ImportMapping[]>([])
  const [selectedProfileId, setSelectedProfileId] = useState<string>('new')
  const [profileName, setProfileName] = useState('Conto principale')
  const [matchedProfileName, setMatchedProfileName] = useState<string | null>(
    null,
  )

  // Anteprima
  const [previewRows, setPreviewRows] = useState<ParsedPreviewRow[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [showDuplicates, setShowDuplicates] = useState(false)

  // Selettore categoria per 1 riga o blocco
  const [pickerTargetIds, setPickerTargetIds] = useState<string[] | null>(null)
  const [pickerCatId, setPickerCatId] = useState<string | null>(null)
  const [pickerSubId, setPickerSubId] = useState<string | null>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resultSummary, setResultSummary] = useState<{
    importedCount: number
    skippedDuplicates: number
  } | null>(null)

  const headerRow = useMemo(() => {
    if (!rawData) return []
    return rawData.rows[skipRows] ?? []
  }, [rawData, skipRows])

  const firstDataRow = useMemo(() => {
    if (!rawData) return []
    return rawData.rows[skipRows + 1] ?? []
  }, [rawData, skipRows])

  const applySuggestedMappingForRow = (
    data: RawTableData,
    headerIdx: number,
    savedMapping: ImportMapping | null,
  ) => {
    const headers = data.rows[headerIdx] ?? []
    const samples = data.rows.slice(headerIdx + 1, headerIdx + 6)
    const guessed = guessColumnMapping(headers, samples)

    // Applica mappatura memorizzata solo se compatibile con il numero di colonne
    if (
      savedMapping &&
      savedMapping.dateCol < headers.length &&
      savedMapping.descCol < headers.length
    ) {
      setDateCol(savedMapping.dateCol)
      setDescCol(savedMapping.descCol)
      setAmountMode(savedMapping.amountMode)
      setAmountCol(savedMapping.amountCol ?? guessed.amountCol ?? 0)
      setIncomeCol(savedMapping.incomeCol ?? guessed.incomeCol ?? 0)
      setExpenseCol(savedMapping.expenseCol ?? guessed.expenseCol ?? 0)
      setDateFormat(savedMapping.dateFormat)
      setSelectedProfileId(savedMapping.id)
      setProfileName(savedMapping.name)
      setMatchedProfileName(savedMapping.name)
    } else {
      setDateCol(guessed.dateCol)
      setDescCol(guessed.descCol)
      setAmountMode(guessed.amountMode)
      setAmountCol(guessed.amountCol ?? 0)
      setIncomeCol(guessed.incomeCol ?? 0)
      setExpenseCol(guessed.expenseCol ?? 0)
      setDateFormat(guessed.dateFormat)
      setMatchedProfileName(null)
    }
  }

  const processArrayBuffer = async (name: string, buffer: ArrayBuffer) => {
    setError(null)
    setLoading(true)
    try {
      const lower = name.toLowerCase()
      let parsed: RawTableData
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        parsed = await parseExcelBuffer(buffer)
      } else if (lower.endsWith('.pdf')) {
        parsed = await parsePdfBuffer(buffer)
      } else {
        parsed = parseCsvBuffer(buffer)
      }

      if (parsed.rows.length < 2) {
        throw new Error('Il file non contiene abbastanza righe da importare.')
      }

      const savedList = await getSavedImportMappings(db)
      setSavedMappings(savedList)

      const matched = findMatchingMappingForRows(parsed.rows, savedList)
      const effectiveSkip = matched
        ? Math.min(matched.skipRows, parsed.rows.length - 2)
        : parsed.suggestedSkipRows

      setFileName(name)
      setRawData(parsed)
      setSkipRows(effectiveSkip)
      if (matched) {
        applySuggestedMappingForRow(parsed, effectiveSkip, matched)
      } else {
        setSelectedProfileId('new')
        setProfileName(
          savedList.length === 0 ? 'Conto principale' : 'Carta prepagata',
        )
        applySuggestedMappingForRow(parsed, effectiveSkip, null)
      }
      setStep('mapping')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossibile leggere il file.',
      )
    } finally {
      setLoading(false)
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const buffer = await file.arrayBuffer()
    await processArrayBuffer(file.name, buffer)
  }

  const handleLoadSampleCsv = async (
    sampleName: string,
    csvContent: string,
  ) => {
    const encoded = new TextEncoder().encode(csvContent)
    await processArrayBuffer(sampleName, encoded.buffer)
  }

  const handleDownloadSampleCsv = (sampleName: string, csvContent: string) => {
    const blob = new Blob([csvContent], {
      type: 'text/csv;charset=utf-8;',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = sampleName
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleBuildPreview = async () => {
    if (!rawData) return
    setError(null)
    setLoading(true)
    try {
      const mappingData: Omit<ImportMapping, 'id' | 'lastUsedAt'> & {
        id?: string
      } = {
        id: selectedProfileId === 'new' ? undefined : selectedProfileId,
        name: profileName.trim() || 'Conto principale',
        headerSignature: buildHeaderSignature(headerRow),
        delimiter: rawData.delimiter,
        encoding: rawData.encoding,
        skipRows,
        dateCol,
        descCol,
        amountMode,
        amountCol: amountMode === 'single' ? amountCol : null,
        incomeCol: amountMode === 'split' ? incomeCol : null,
        expenseCol: amountMode === 'split' ? expenseCol : null,
        dateFormat,
      }

      const saved = await saveImportMapping(db, mappingData)
      setSelectedProfileId(saved.id)
      setSavedMappings(await getSavedImportMappings(db))
      const existingCounts = await getExistingDedupCounts(db)
      const rows = buildPreviewRows(
        rawData.rows,
        mappingData,
        rules,
        existingCounts,
      )

      if (rows.length === 0) {
        setError(
          'Nessuna riga valida trovata con queste colonne. Controlla Data, Descrizione, Importo e la riga di intestazione.',
        )
        return
      }

      setPreviewRows(rows)
      setSelectedIds([])
      setShowDuplicates(false)
      setStep('preview')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Errore generazione anteprima',
      )
    } finally {
      setLoading(false)
    }
  }

  const stats = useMemo(() => {
    let toImport = 0
    let duplicates = 0
    let uncategorized = 0
    let ignored = 0
    let likelyTransfers = 0

    for (const r of previewRows) {
      if (r.isDuplicate) {
        duplicates++
        continue
      }
      toImport++
      if (r.status === 'ignored') ignored++
      else if (r.status === 'uncategorized') uncategorized++
      if (r.isLikelyTransfer && r.status !== 'ignored') likelyTransfers++
    }
    return { toImport, duplicates, uncategorized, ignored, likelyTransfers }
  }, [previewRows])

  const visiblePreviewRows = useMemo(
    () =>
      showDuplicates
        ? previewRows
        : previewRows.filter((r) => !r.isDuplicate),
    [previewRows, showDuplicates],
  )

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const toggleSelect = (tempId: string) => {
    setSelectedIds((prev) =>
      prev.includes(tempId)
        ? prev.filter((x) => x !== tempId)
        : [...prev, tempId],
    )
  }

  const updatePreviewRows = (
    ids: string[],
    updater: (r: ParsedPreviewRow) => ParsedPreviewRow,
  ) => {
    const idSet = new Set(ids)
    setPreviewRows((prev) =>
      prev.map((r) => (idSet.has(r.tempId) ? updater(r) : r)),
    )
  }

  const handleIgnoreLikelyTransfers = () => {
    const targetIds = previewRows
      .filter((r) => !r.isDuplicate && r.isLikelyTransfer)
      .map((r) => r.tempId)
    updatePreviewRows(targetIds, (r) => ({ ...r, status: 'ignored' }))
  }

  const openCategoryPicker = (ids: string[]) => {
    const first = previewRows.find((r) => r.tempId === ids[0])
    setPickerTargetIds(ids)
    setPickerCatId(first?.categoryId ?? null)
    setPickerSubId(first?.subcategoryId ?? null)
  }

  const pickerFlowKind: FlowKind = useMemo(() => {
    if (!pickerTargetIds) return 'expense'
    const first = previewRows.find((r) => r.tempId === pickerTargetIds[0])
    return first?.type ?? 'expense'
  }, [pickerTargetIds, previewRows])

  const pickerHasMixedTypes = useMemo(() => {
    if (!pickerTargetIds || pickerTargetIds.length <= 1) return false
    const idSet = new Set(pickerTargetIds)
    const types = new Set(
      previewRows.filter((r) => idSet.has(r.tempId)).map((r) => r.type),
    )
    return types.size > 1
  }, [pickerTargetIds, previewRows])

  const pickerMacros: Category[] = useMemo(
    () => macros.filter((m) => m.kind === pickerFlowKind),
    [macros, pickerFlowKind],
  )

  const handleConfirmImport = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await commitImportedRows(db, previewRows, {
        fileName,
        profileName,
      })
      setResultSummary(res)
      setStep('done')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Errore durante il salvataggio',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4 pb-16">
      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/15 p-3.5 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* STEP 1: UPLOAD */}
      {step === 'upload' && (
        <div className="space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-[#45b398]/40 bg-[#151e1b] p-7 text-center transition hover:border-[#45b398] hover:bg-[#192521]">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#45b398]/15 text-[#6bd9be]">
              <Upload className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                {loading
                  ? 'Lettura del file in corso...'
                  : 'Scegli estratto conto (CSV, Excel, PDF)'}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Formati supportati: .csv, .xlsx, .xls (consigliati) o .pdf
                testuale
              </div>
            </div>
            <input
              type="file"
              accept=".csv,.txt,.xlsx,.xls,.pdf"
              disabled={loading}
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
          </label>

          <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-4 space-y-2.5 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-white">
              <FileSpreadsheet className="h-4 w-4 text-[#52c4a8]" />
              <span>Privacy &amp; formati italiani</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              Il file viene letto <strong>solo sul tuo dispositivo</strong>.
              Riconosce automaticamente separatore <code>;</code>, importi come{' '}
              <code>1.234,56</code>, date <code>gg/mm/aaaa</code>, codifiche
              Windows-1252/UTF-8 e righe di intestazione prima della tabella.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <FileText className="h-4 w-4 text-amber-300" />
              <span>File di esempio per provare entrambi i profili</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1.5 rounded-xl bg-[#0d1311]/70 p-2.5">
                <div className="text-[11px] font-semibold text-slate-200">
                  1. Conto Bancario (Dare / Avere)
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void handleLoadSampleCsv(
                        'esempio-conto-bancario.csv',
                        SAMPLE_BANK_SPLIT_CSV,
                      )
                    }
                    className="flex-1 rounded-lg bg-[#45b398] px-2.5 py-2 text-[11px] font-bold text-[#071612] hover:bg-[#52c4a8]"
                  >
                    Carica ora
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadSampleCsv(
                        'esempio-conto-bancario.csv',
                        SAMPLE_BANK_SPLIT_CSV,
                      )
                    }
                    title="Scarica CSV Conto Bancario"
                    className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-2 text-[11px] text-slate-200 hover:bg-white/10"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl bg-[#0d1311]/70 p-2.5">
                <div className="text-[11px] font-semibold text-slate-200">
                  2. Carta Prepagata (Importo +/-)
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void handleLoadSampleCsv(
                        'esempio-carta-prepagata.csv',
                        SAMPLE_PREPAID_CSV,
                      )
                    }
                    className="flex-1 rounded-lg bg-[#45b398] px-2.5 py-2 text-[11px] font-bold text-[#071612] hover:bg-[#52c4a8]"
                  >
                    Carica ora
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadSampleCsv(
                        'esempio-carta-prepagata.csv',
                        SAMPLE_PREPAID_CSV,
                      )
                    }
                    title="Scarica CSV Carta Prepagata"
                    className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-2 text-[11px] text-slate-200 hover:bg-white/10"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Ultime importazioni con Annulla import */}
          {importBatches.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <History className="h-4 w-4 text-[#52c4a8]" />
                <span>Ultime importazioni</span>
              </div>
              {undoToast && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
                  {undoToast}
                </div>
              )}
              <div className="divide-y divide-white/5 rounded-xl bg-[#0d1311]/70">
                {importBatches.slice(0, 8).map((batch) => (
                  <div
                    key={batch.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-200">
                        {batch.fileName}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {batch.profileName} · +{batch.transactionCount} movimenti
                        ·{' '}
                        {formatShortItalianDate(
                          new Date(batch.importedAt).toISOString().slice(0, 10),
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          !window.confirm(
                            `Annullare l'importazione "${batch.fileName}"? Verranno rimossi tutti i movimenti importati da quel file.`,
                          )
                        ) {
                          return
                        }
                        const removed = await undoImportBatch(db, batch.id)
                        setUndoToast(
                          `Importazione annullata: rimossi ${removed} movimenti.`,
                        )
                        setTimeout(() => setUndoToast(null), 3500)
                      }}
                      title="Annulla importazione"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Annulla
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 2: MAPPATURA COLONNE */}
      {step === 'mapping' && rawData && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep('upload')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#52c4a8]"
            >
              <ArrowLeft className="h-4 w-4" />
              Cambia file
            </button>
            <span className="max-w-[200px] truncate text-xs text-slate-400">
              {fileName}
            </span>
          </div>

          {matchedProfileName && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Profilo riconosciuto automaticamente:{' '}
                <strong>{matchedProfileName}</strong>
              </span>
            </div>
          )}

          {/* Profilo mappatura (Conto / Prepagata) */}
          <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-white">
                Profilo colonne (es. Conto o Carta)
              </label>
              {savedMappings.length > 0 && (
                <select
                  value={selectedProfileId}
                  onChange={(e) => {
                    const val = e.target.value
                    setSelectedProfileId(val)
                    if (val === 'new') {
                      setProfileName('')
                      applySuggestedMappingForRow(rawData, skipRows, null)
                    } else {
                      const found = savedMappings.find((m) => m.id === val)
                      if (found) {
                        const targetSkip = Math.min(
                          found.skipRows,
                          rawData.rows.length - 2,
                        )
                        setSkipRows(targetSkip)
                        applySuggestedMappingForRow(rawData, targetSkip, found)
                      }
                    }
                  }}
                  className="rounded-xl border border-white/10 bg-[#0d1311] px-2.5 py-1.5 text-xs text-white"
                >
                  {savedMappings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                  <option value="new">+ Nuovo profilo</option>
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder="Es. Conto Banca o Carta Prepagata"
                className="flex-1 rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
              />
              {selectedProfileId !== 'new' && (
                <button
                  type="button"
                  onClick={async () => {
                    await deleteImportMapping(db, selectedProfileId)
                    const nextList = await getSavedImportMappings(db)
                    setSavedMappings(nextList)
                    setSelectedProfileId('new')
                    setMatchedProfileName(null)
                  }}
                  title="Elimina questo profilo"
                  className="rounded-xl bg-rose-500/15 p-2 text-rose-300 hover:bg-rose-500/25"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Riga di intestazione */}
          <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-white">
                Riga con i titoli delle colonne
              </label>
              <select
                value={skipRows}
                onChange={(e) => {
                  const idx = Number(e.target.value)
                  setSkipRows(idx)
                  applySuggestedMappingForRow(rawData, idx, null)
                }}
                className="rounded-xl border border-white/10 bg-[#0d1311] px-2.5 py-1.5 text-xs text-white"
              >
                {rawData.rows.slice(0, 15).map((r, idx) => (
                  <option key={idx} value={idx}>
                    Riga {idx + 1}: {r.slice(0, 3).join(' | ').slice(0, 36)}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-[11px] text-slate-400">
              Codifica: <code>{rawData.encoding}</code> · Colonne trovate:{' '}
              <strong>{headerRow.length}</strong>
            </div>
          </div>

          {/* Selettori colonne */}
          <div className="rounded-2xl border border-white/10 bg-[#151e1b] p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Colonna Data
                </label>
                <select
                  value={dateCol}
                  onChange={(e) => setDateCol(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2 text-xs text-white"
                >
                  {headerRow.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Colonna ${i + 1}`} (es.{' '}
                      {(firstDataRow[i] ?? '').slice(0, 18)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Formato Data
                </label>
                <select
                  value={dateFormat}
                  onChange={(e) =>
                    setDateFormat(
                      e.target.value as 'DD/MM/YYYY' | 'YYYY-MM-DD',
                    )
                  }
                  className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2 text-xs text-white"
                >
                  <option value="DD/MM/YYYY">Italiano (gg/mm/aaaa)</option>
                  <option value="YYYY-MM-DD">ISO (aaaa-mm-gg)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Colonna Descrizione
              </label>
              <select
                value={descCol}
                onChange={(e) => setDescCol(Number(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2 text-xs text-white"
              >
                {headerRow.map((h, i) => (
                  <option key={i} value={i}>
                    {h || `Colonna ${i + 1}`} (es.{' '}
                    {(firstDataRow[i] ?? '').slice(0, 26)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Come sono espressi gli importi?
              </label>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#0d1311] p-1">
                <button
                  type="button"
                  onClick={() => setAmountMode('single')}
                  className={`rounded-lg py-2 text-xs font-semibold ${
                    amountMode === 'single'
                      ? 'bg-[#45b398]/25 text-[#7de4ca]'
                      : 'text-slate-400'
                  }`}
                >
                  Colonna unica (+/-)
                </button>
                <button
                  type="button"
                  onClick={() => setAmountMode('split')}
                  className={`rounded-lg py-2 text-xs font-semibold ${
                    amountMode === 'split'
                      ? 'bg-[#45b398]/25 text-[#7de4ca]'
                      : 'text-slate-400'
                  }`}
                >
                  Entrate / Uscite separate
                </button>
              </div>
            </div>

            {amountMode === 'single' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Colonna Importo
                </label>
                <select
                  value={amountCol}
                  onChange={(e) => setAmountCol(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-3 py-2 text-xs text-white"
                >
                  {headerRow.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Colonna ${i + 1}`} (es.{' '}
                      {(firstDataRow[i] ?? '').slice(0, 18)})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Uscite (Dare)
                  </label>
                  <select
                    value={expenseCol}
                    onChange={(e) => setExpenseCol(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-2.5 py-2 text-xs text-white"
                  >
                    {headerRow.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Col. ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Entrate (Avere)
                  </label>
                  <select
                    value={incomeCol}
                    onChange={(e) => setIncomeCol(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-[#0d1311] px-2.5 py-2 text-xs text-white"
                  >
                    {headerRow.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Col. ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void handleBuildPreview()}
              className="w-full rounded-2xl bg-[#45b398] py-3.5 text-sm font-bold text-[#071612] hover:bg-[#52c4a8]"
            >
              Genera anteprima movimenti
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: ANTEPRIMA PRIMA DEL SALVATAGGIO */}
      {step === 'preview' && (
        <div className="space-y-3.5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep('mapping')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#52c4a8]"
            >
              <ArrowLeft className="h-4 w-4" />
              Modifica colonne
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmImport()}
              disabled={loading || stats.toImport === 0}
              className="rounded-xl bg-[#45b398] px-4 py-2 text-xs font-bold text-[#071612] disabled:opacity-40"
            >
              Importa {stats.toImport} movimenti
            </button>
          </div>

          {/* Contatori anteprima */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-[#151e1b] p-2.5">
              <div className="text-[10px] text-slate-400">Nuovi</div>
              <div className="text-base font-bold text-[#6bd9be]">
                {stats.toImport}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#151e1b] p-2.5">
              <div className="text-[10px] text-slate-400">Duplicati saltati</div>
              <div className="text-base font-bold text-slate-300">
                {stats.duplicates}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#151e1b] p-2.5">
              <div className="text-[10px] text-slate-400">Da categorizzare</div>
              <div className="text-base font-bold text-amber-300">
                {stats.uncategorized}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#151e1b] p-2.5">
              <div className="text-[10px] text-slate-400">Da ignorare</div>
              <div className="text-base font-bold text-slate-400">
                {stats.ignored}
              </div>
            </div>
          </div>

          {/* Avviso duplicati e giroconti */}
          {stats.duplicates > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#151e1b] px-3 py-2 text-xs text-slate-300">
              <span>
                <strong>{stats.duplicates}</strong> moviment
                {stats.duplicates === 1 ? 'o già presente saltato' : 'i già presenti saltati'}
              </span>
              <button
                type="button"
                onClick={() => setShowDuplicates((v) => !v)}
                className="font-medium text-[#52c4a8]"
              >
                {showDuplicates ? 'Nascondi' : 'Mostra'}
              </button>
            </div>
          )}

          {stats.likelyTransfers > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              <span>
                Trovat{stats.likelyTransfers === 1 ? 'o' : 'i'}{' '}
                <strong>{stats.likelyTransfers}</strong> possibil
                {stats.likelyTransfers === 1 ? 'e giroconto' : 'i giroconti'}
              </span>
              <button
                type="button"
                onClick={handleIgnoreLikelyTransfers}
                className="shrink-0 rounded-lg bg-sky-500/20 px-2.5 py-1 font-semibold text-sky-100"
              >
                Segna come Ignora
              </button>
            </div>
          )}

          {/* Controlli selezione multipla */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.length ===
                      visiblePreviewRows.filter((r) => !r.isDuplicate).length
                      ? []
                      : visiblePreviewRows
                          .filter((r) => !r.isDuplicate)
                          .map((r) => r.tempId),
                  )
                }
                className="font-medium text-[#52c4a8]"
              >
                {selectedIds.length > 0
                  ? 'Deseleziona tutti'
                  : 'Seleziona tutti'}
              </button>
              {stats.uncategorized > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      previewRows
                        .filter(
                          (r) => !r.isDuplicate && r.status === 'uncategorized',
                        )
                        .map((r) => r.tempId),
                    )
                  }
                  className="text-amber-300"
                >
                  Seleziona Da categ.
                </button>
              )}
            </div>
            <span className="text-slate-500">
              {selectedIds.length > 0 && `${selectedIds.length} selezionati`}
            </span>
          </div>

          {/* Lista righe anteprima */}
          <div className="space-y-2">
            {visiblePreviewRows.map((row) => {
              const macro = row.categoryId ? byId.get(row.categoryId) : null
              const sub = row.subcategoryId ? byId.get(row.subcategoryId) : null
              const isExpense = row.type === 'expense'
              const isSelected = selectedSet.has(row.tempId)
              const isPaypal =
                row.originalDescription.toLowerCase().includes('paypal') ||
                macro?.name.toLowerCase() === 'paypal' ||
                sub?.name.toLowerCase() === 'paypal'
              const reimbMatch =
                !row.isDuplicate &&
                !isExpense &&
                row.status !== 'ignored'
                  ? findMatchingSplitExpenseForIncome(
                      row.date,
                      row.amountCents,
                      row.categoryId,
                      splitExpensesInDb,
                    )
                  : null

              return (
                <div
                  key={row.tempId}
                  className={`rounded-2xl border p-3 ${
                    row.isDuplicate
                      ? 'border-white/5 bg-[#121816] opacity-55'
                      : isSelected
                        ? 'border-[#45b398] bg-[#182622]'
                        : 'border-white/10 bg-[#151e1b]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      {!row.isDuplicate && (
                        <button
                          type="button"
                          onClick={() => toggleSelect(row.tempId)}
                          className="mt-0.5 text-slate-400 hover:text-[#52c4a8]"
                        >
                          {isSelected ? (
                            <CheckSquare className="h-4 w-4 text-[#52c4a8]" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                          <span>{formatShortItalianDate(row.date)}</span>
                          {row.isDuplicate && (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
                              Già presente · Saltato
                            </span>
                          )}
                          {row.isLikelyTransfer && !row.isDuplicate && (
                            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-200">
                              Possibile giroconto
                            </span>
                          )}
                          {reimbMatch && (
                            <span className="rounded bg-[#45b398]/20 px-1.5 py-0.5 text-[10px] text-[#7de4ca]">
                              Possibile rimborso di {reimbMatch.expense.customName}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          disabled={row.isDuplicate}
                          value={row.customName}
                          onChange={(e) =>
                            updatePreviewRows([row.tempId], (r) => ({
                              ...r,
                              customName: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold text-white hover:border-white/10 focus:border-[#45b398] focus:bg-[#0d1311] focus:outline-none"
                        />
                        <div className="truncate px-1 text-[11px] text-slate-500">
                          Originale: {row.originalDescription}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 text-sm font-bold tabular-nums ${
                        row.status === 'ignored' || row.isDuplicate
                          ? 'text-slate-500 line-through'
                          : isExpense
                            ? 'text-rose-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      {formatCurrencyCents(row.amountCents, {
                        signedExpense: isExpense,
                        showPlus: !isExpense,
                      })}
                    </span>
                  </div>

                  {!row.isDuplicate && (
                    <div className="mt-2 space-y-2 pl-6">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openCategoryPicker([row.tempId])}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-medium ${
                            row.status === 'ignored'
                              ? 'bg-white/5 text-slate-400'
                              : macro
                                ? 'bg-white/10 text-white'
                                : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{
                              backgroundColor: macro?.color ?? '#F59E0B',
                            }}
                          />
                          {macro
                            ? `${macro.name}${sub ? ` / ${sub.name}` : ''}`
                            : 'Da categorizzare'}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            updatePreviewRows([row.tempId], (r) => ({
                              ...r,
                              status:
                                r.status === 'ignored'
                                  ? r.categoryId
                                    ? 'categorized'
                                    : 'uncategorized'
                                  : 'ignored',
                            }))
                          }
                          className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] ${
                            row.status === 'ignored'
                              ? 'bg-sky-500/20 text-sky-200'
                              : 'bg-white/5 text-slate-400 hover:bg-white/10'
                          }`}
                        >
                          <EyeOff className="h-3 w-3" />
                          {row.status === 'ignored' ? 'Ignorato' : 'Ignora'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const norm = normalizeTextForRule(
                              row.originalDescription,
                              false,
                            )
                            const similar = visiblePreviewRows
                              .filter(
                                (o) =>
                                  !o.isDuplicate &&
                                  o.type === row.type &&
                                  normalizeTextForRule(
                                    o.originalDescription,
                                    false,
                                  ) === norm,
                              )
                              .map((o) => o.tempId)
                            setSelectedIds(similar)
                          }}
                          className="rounded-xl bg-white/5 px-2 py-1 text-[11px] text-slate-400 hover:bg-white/10"
                        >
                          Seleziona simili
                        </button>
                      </div>

                      {/* Nota rapida (in particolare utile per PayPal) */}
                      {(isPaypal || row.note) && (
                        <input
                          type="text"
                          value={row.note}
                          onChange={(e) =>
                            updatePreviewRows([row.tempId], (r) => ({
                              ...r,
                              note: e.target.value,
                            }))
                          }
                          placeholder="Nota PayPal (es. cosa hai comprato)..."
                          className="w-full rounded-lg border border-white/10 bg-[#0d1311] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#45b398] focus:outline-none"
                        />
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Barra azioni in blocco */}
          {selectedIds.length > 0 && (
            <div className="fixed inset-x-4 bottom-20 z-30 mx-auto flex max-w-lg items-center justify-between gap-2 rounded-2xl border border-[#45b398]/40 bg-[#14231e] p-3 shadow-2xl">
              <span className="text-xs font-semibold text-white">
                {selectedIds.length} selezionat
                {selectedIds.length === 1 ? 'o' : 'i'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openCategoryPicker(selectedIds)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#45b398] px-3 py-2 text-xs font-bold text-[#071612]"
                >
                  <Tag className="h-3.5 w-3.5" />
                  Categoria
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updatePreviewRows(selectedIds, (r) => ({
                      ...r,
                      status: 'ignored',
                    }))
                    setSelectedIds([])
                  }}
                  className="rounded-xl bg-white/10 px-3 py-2 text-xs text-slate-200"
                >
                  Ignora
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 4: COMPLETATO */}
      {step === 'done' && resultSummary && (
        <div className="space-y-4 rounded-3xl border border-emerald-500/30 bg-[#151e1b] p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
            <Check className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">
              Importazione completata!
            </h3>
            <p className="mt-1 text-sm text-slate-300">
              Importati <strong>{resultSummary.importedCount}</strong> nuovi
              movimenti
              {resultSummary.skippedDuplicates > 0 && (
                <>
                  {' '}
                  · saltati{' '}
                  <strong>{resultSummary.skippedDuplicates}</strong> duplicati
                </>
              )}
              .
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onImportDone('home')}
              className="rounded-2xl bg-[#45b398] py-3 text-sm font-bold text-[#071612]"
            >
              Vai alla Home
            </button>
            <button
              type="button"
              onClick={() => onImportDone('movements')}
              className="rounded-2xl bg-white/10 py-3 text-sm font-semibold text-white"
            >
              Vai a Da categorizzare
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setStep('upload')
              setRawData(null)
              setPreviewRows([])
            }}
            className="text-xs text-[#52c4a8] hover:underline"
          >
            Importa un altro file
          </button>
        </div>
      )}

      {/* MODALE CATEGORIA IN ANTEPRIMA */}
      {pickerTargetIds && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#151e1b] p-5 pb-7 sm:rounded-3xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                Scegli categoria ({pickerTargetIds.length})
              </h3>
              <button
                type="button"
                onClick={() => setPickerTargetIds(null)}
                className="text-xs text-slate-400"
              >
                Chiudi
              </button>
            </div>

            {pickerHasMixedTypes ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/15 p-3 text-xs text-amber-200">
                Hai selezionato sia Uscite che Entrate: seleziona solo righe
                dello stesso tipo.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPickerCatId(null)
                      setPickerSubId(null)
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs ${
                      pickerCatId === null
                        ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400'
                        : 'bg-white/5 text-slate-400'
                    }`}
                  >
                    Da categorizzare
                  </button>
                  {pickerMacros.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setPickerCatId(m.id)
                        setPickerSubId(null)
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
                        pickerCatId === m.id
                          ? 'bg-white/15 text-white ring-1 ring-[#45b398]'
                          : 'bg-[#0d1311] text-slate-300'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: m.color }}
                      />
                      {m.name}
                    </button>
                  ))}
                </div>

                {pickerCatId &&
                  (subsByParent.get(pickerCatId) ?? []).length > 0 && (
                    <div className="rounded-xl border border-white/10 bg-[#0d1311]/70 p-2.5">
                      <div className="mb-1.5 text-[11px] text-slate-400">
                        Sottocategoria:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(subsByParent.get(pickerCatId) ?? []).map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() =>
                              setPickerSubId(pickerSubId === s.id ? null : s.id)
                            }
                            className={`rounded-full px-2.5 py-1 text-xs ${
                              pickerSubId === s.id
                                ? 'bg-[#45b398]/25 text-[#7de4ca] ring-1 ring-[#45b398]'
                                : 'bg-white/5 text-slate-300'
                            }`}
                          >
                            {s.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                <button
                  type="button"
                  onClick={() => {
                    updatePreviewRows(pickerTargetIds, (r) => ({
                      ...r,
                      categoryId: pickerCatId,
                      subcategoryId: pickerCatId ? pickerSubId : null,
                      status: pickerCatId ? 'categorized' : 'uncategorized',
                    }))
                    setPickerTargetIds(null)
                    setSelectedIds([])
                  }}
                  className="w-full rounded-2xl bg-[#45b398] py-3 text-sm font-bold text-[#071612]"
                >
                  Applica
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
