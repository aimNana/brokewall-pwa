import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckSquare,
  Download,
  EyeOff,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  History,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useVaultState } from '../db/appVault'
import {
  createMacroCategory,
  createSubcategory,
} from '../db/categoryService'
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
import { createRule } from '../db/ruleService'
import { CATEGORY_COLOR_PALETTE } from '../db/seed'
import type { Category, FlowKind, ImportMapping } from '../db/types'
import { useCategories } from '../hooks/useCategories'
import { useRules } from '../hooks/useRules'
import { parseExcelBuffer, parsePdfBuffer } from '../utils/excelAndPdfImport'
import { formatCurrencyCents, formatShortItalianDate } from '../utils/format'
import { findMatchingSplitExpenseForIncome } from '../utils/reimbursementDetector'
import {
  doesRuleMatch,
  normalizeTextForRule,
  suggestRulePatternFromDescription,
} from '../utils/rulesEngine'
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
  const [mappingNotice, setMappingNotice] = useState<string | null>(null)

  // Anteprima
  const [previewRows, setPreviewRows] = useState<ParsedPreviewRow[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [showDuplicates, setShowDuplicates] = useState(false)

  // Selettore categoria per 1 riga o blocco
  const [pickerTargetIds, setPickerTargetIds] = useState<string[] | null>(null)
  const [pickerCatId, setPickerCatId] = useState<string | null>(null)
  const [pickerSubId, setPickerSubId] = useState<string | null>(null)
  const [creatingCatMode, setCreatingCatMode] = useState<'none' | 'macro' | 'sub'>(
    'none',
  )
  const [newCatName, setNewCatName] = useState('')
  const [newCatColor, setNewCatColor] = useState<string>(
    CATEGORY_COLOR_PALETTE[0],
  )
  const [newCatParentId, setNewCatParentId] = useState('')
  const [pickerError, setPickerError] = useState<string | null>(null)
  const [saveRuleOnApply, setSaveRuleOnApply] = useState(false)
  const [pickerRulePattern, setPickerRulePattern] = useState('')

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resultSummary, setResultSummary] = useState<{
    importedCount: number
    skippedDuplicates: number
  } | null>(null)

  const headerRow = useMemo(() => {
    if (!rawData) return []
    if (skipRows < 0) {
      const firstLen = rawData.rows[0]?.length ?? 0
      return Array.from({ length: firstLen }, (_, i) => `Colonna ${i + 1}`)
    }
    return rawData.rows[skipRows] ?? []
  }, [rawData, skipRows])

  const liveMappingRows = useMemo(() => {
    if (!rawData) return []
    return buildPreviewRows(
      rawData.rows,
      {
        skipRows,
        dateCol,
        descCol,
        amountMode,
        amountCol: amountMode === 'single' ? amountCol : null,
        incomeCol: amountMode === 'split' ? incomeCol : null,
        expenseCol: amountMode === 'split' ? expenseCol : null,
        dateFormat,
      },
      rules,
      new Map(),
    )
  }, [
    rawData,
    skipRows,
    dateCol,
    descCol,
    amountMode,
    amountCol,
    incomeCol,
    expenseCol,
    dateFormat,
    rules,
  ])

  const computeSuggestedMappingForRow = (
    data: RawTableData,
    headerIdx: number,
    savedMapping: ImportMapping | null,
  ) => {
    const headers = headerIdx >= 0 ? (data.rows[headerIdx] ?? []) : []
    const samples = data.rows.slice(Math.max(0, headerIdx + 1), Math.max(0, headerIdx + 1) + 12)
    const guessed = guessColumnMapping(headers, samples)
    const maxCols = Math.max(
      headers.length,
      samples[0]?.length ?? 0,
      1,
    )

    if (
      savedMapping &&
      savedMapping.dateCol < maxCols &&
      savedMapping.descCol < maxCols
    ) {
      return {
        dateCol: savedMapping.dateCol,
        descCol: savedMapping.descCol,
        amountMode: savedMapping.amountMode,
        amountCol: savedMapping.amountCol ?? guessed.amountCol ?? 0,
        incomeCol: savedMapping.incomeCol ?? guessed.incomeCol ?? 0,
        expenseCol: savedMapping.expenseCol ?? guessed.expenseCol ?? 0,
        dateFormat: savedMapping.dateFormat,
        profileId: savedMapping.id,
        profileName: savedMapping.name,
        matchedName: savedMapping.name as string | null,
      }
    }

    return {
      dateCol: guessed.dateCol,
      descCol: guessed.descCol,
      amountMode: guessed.amountMode,
      amountCol: guessed.amountCol ?? 0,
      incomeCol: guessed.incomeCol ?? 0,
      expenseCol: guessed.expenseCol ?? 0,
      dateFormat: guessed.dateFormat,
      profileId: 'new',
      profileName: null as string | null,
      matchedName: null as string | null,
    }
  }

  const applySuggestedMappingForRow = (
    data: RawTableData,
    headerIdx: number,
    savedMapping: ImportMapping | null,
  ) => {
    const resolved = computeSuggestedMappingForRow(
      data,
      headerIdx,
      savedMapping,
    )
    setDateCol(resolved.dateCol)
    setDescCol(resolved.descCol)
    setAmountMode(resolved.amountMode)
    setAmountCol(resolved.amountCol)
    setIncomeCol(resolved.incomeCol)
    setExpenseCol(resolved.expenseCol)
    setDateFormat(resolved.dateFormat)
    setMatchedProfileName(resolved.matchedName)
    if (resolved.profileId !== 'new' && resolved.profileName) {
      setSelectedProfileId(resolved.profileId)
      setProfileName(resolved.profileName)
    }
    return resolved
  }

  const processArrayBuffer = async (name: string, buffer: ArrayBuffer) => {
    setError(null)
    setMappingNotice(null)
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

      const isPdf = parsed.sourceKind === 'pdf'
      const savedList = isPdf ? [] : await getSavedImportMappings(db)
      setSavedMappings(savedList)

      const matched = isPdf
        ? null
        : findMatchingMappingForRows(parsed.rows, savedList)
      const effectiveSkip = isPdf
        ? 0
        : matched
          ? Math.min(matched.skipRows, parsed.rows.length - 2)
          : parsed.suggestedSkipRows

      setFileName(name)
      setRawData(parsed)
      setSkipRows(effectiveSkip)

      let resolved = computeSuggestedMappingForRow(parsed, effectiveSkip, matched)
      if (isPdf) {
        resolved = {
          dateCol: 0,
          descCol: 1,
          amountMode: 'single',
          amountCol: 2,
          incomeCol: 0,
          expenseCol: 0,
          dateFormat: 'DD/MM/YYYY',
          profileId: 'new',
          profileName: 'Estratto conto PDF',
          matchedName: null,
        }
      }

      setDateCol(resolved.dateCol)
      setDescCol(resolved.descCol)
      setAmountMode(resolved.amountMode)
      setAmountCol(resolved.amountCol)
      setIncomeCol(resolved.incomeCol)
      setExpenseCol(resolved.expenseCol)
      setDateFormat(resolved.dateFormat)
      setMatchedProfileName(resolved.matchedName)
      setSelectedProfileId(resolved.profileId)
      setProfileName(
        resolved.profileName ??
          (isPdf
            ? 'Estratto conto PDF'
            : savedList.length === 0
              ? 'Conto principale'
              : 'Carta prepagata'),
      )

      // Calcola subito l'anteprima: se funziona, salta la configurazione manuale!
      const existingCounts = await getExistingDedupCounts(db)
      const autoPreview = buildPreviewRows(
        parsed.rows,
        {
          skipRows: effectiveSkip,
          dateCol: resolved.dateCol,
          descCol: resolved.descCol,
          amountMode: resolved.amountMode,
          amountCol: resolved.amountMode === 'single' ? resolved.amountCol : null,
          incomeCol: resolved.amountMode === 'split' ? resolved.incomeCol : null,
          expenseCol: resolved.amountMode === 'split' ? resolved.expenseCol : null,
          dateFormat: resolved.dateFormat,
        },
        rules,
        existingCounts,
      )

      if (autoPreview.length > 0 || isPdf) {
        setPreviewRows(autoPreview)
        setSelectedIds([])
        setShowDuplicates(false)
        setStep('preview')
      } else {
        setMappingNotice(
          'Non ho riconosciuto automaticamente tutte le colonne: imposta Data, Descrizione e Importo nella tabella qui sotto.',
        )
        setStep('mapping')
      }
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
        headerSignature: skipRows >= 0 ? buildHeaderSignature(headerRow) : '',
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
          'Nessuna riga valida trovata con queste colonne. Tocca le intestazioni nella tabella per assegnare Data, Descrizione e Importo.',
        )
        return
      }

      setMappingNotice(null)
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
    setCreatingCatMode('none')
    setNewCatName('')
    setNewCatParentId(first?.categoryId ?? '')
    setPickerError(null)
    setSaveRuleOnApply(false)
    setPickerRulePattern(
      first
        ? suggestRulePatternFromDescription(
            first.customName || first.originalDescription,
          )
        : '',
    )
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

  const matchingPreviewForRuleCount = useMemo(() => {
    if (!pickerTargetIds || !saveRuleOnApply) return 0
    const clean = pickerRulePattern.trim()
    if (!clean) return 0
    const targetSet = new Set(pickerTargetIds)
    return previewRows.filter(
      (r) =>
        !r.isDuplicate &&
        r.status !== 'ignored' &&
        !targetSet.has(r.tempId) &&
        r.type === pickerFlowKind &&
        doesRuleMatch(`${r.customName} ${r.originalDescription}`, clean),
    ).length
  }, [
    pickerTargetIds,
    saveRuleOnApply,
    pickerRulePattern,
    previewRows,
    pickerFlowKind,
  ])

  const handleCreateCategoryInPicker = async () => {
    const trimmed = newCatName.trim()
    if (!trimmed) {
      setPickerError('Scrivi il nome della nuova categoria')
      return
    }
    setPickerError(null)
    try {
      if (creatingCatMode === 'macro') {
        const created = await createMacroCategory(db, {
          name: trimmed,
          kind: pickerFlowKind,
          color: newCatColor,
        })
        setPickerCatId(created.id)
        setPickerSubId(null)
      } else if (creatingCatMode === 'sub') {
        const targetParent =
          newCatParentId || pickerCatId || pickerMacros[0]?.id
        if (!targetParent) return
        const created = await createSubcategory(db, {
          name: trimmed,
          parentId: targetParent,
        })
        setPickerCatId(targetParent)
        setPickerSubId(created.id)
      }
      setNewCatName('')
      setCreatingCatMode('none')
    } catch (err) {
      setPickerError(
        err instanceof Error ? err.message : 'Errore creazione categoria',
      )
    }
  }

  const handleApplyPicker = async () => {
    if (!pickerTargetIds) return
    setPickerError(null)

    const targetIds = new Set(pickerTargetIds)
    const cleanPattern = pickerRulePattern.trim()

    if (pickerCatId && saveRuleOnApply) {
      if (!cleanPattern) {
        setPickerError('Scrivi una parola chiave per la regola')
        return
      }
      await createRule(db, {
        pattern: cleanPattern,
        kind: pickerFlowKind,
        categoryId: pickerCatId,
        subcategoryId: pickerSubId,
        applyToPastUncategorized: true,
      })
    }

    setPreviewRows((prev) =>
      prev.map((r) => {
        const isExplicitTarget = targetIds.has(r.tempId)
        const matchesNewRule =
          Boolean(pickerCatId) &&
          saveRuleOnApply &&
          Boolean(cleanPattern) &&
          !r.isDuplicate &&
          r.status !== 'ignored' &&
          r.type === pickerFlowKind &&
          doesRuleMatch(`${r.customName} ${r.originalDescription}`, cleanPattern)

        if (!isExplicitTarget && !matchesNewRule) return r

        return {
          ...r,
          categoryId: pickerCatId,
          subcategoryId: pickerCatId ? pickerSubId : null,
          status: pickerCatId ? 'categorized' : 'uncategorized',
          matchedRulePattern:
            matchesNewRule && cleanPattern
              ? cleanPattern
              : r.matchedRulePattern,
        }
      }),
    )

    setPickerTargetIds(null)
    setSelectedIds([])
  }

  const handleConfirmImport = async () => {
    setLoading(true)
    setError(null)
    try {
      if (rawData && rawData.sourceKind !== 'pdf') {
        await saveImportMapping(db, {
          id: selectedProfileId === 'new' ? undefined : selectedProfileId,
          name: profileName.trim() || 'Conto principale',
          headerSignature: skipRows >= 0 ? buildHeaderSignature(headerRow) : '',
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
        })
      }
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
          <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-[#f59e0b]/40 bg-[#261a17] p-7 text-center transition hover:border-[#f59e0b] hover:bg-[#31201b]">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f59e0b]/15 text-[#fcd34d]">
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

          <div className="rounded-2xl border border-white/10 bg-[#261a17] p-4 space-y-2.5 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-white">
              <FileSpreadsheet className="h-4 w-4 text-[#fbbf24]" />
              <span>Privacy &amp; formati italiani</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              Il file viene letto <strong>solo sul tuo dispositivo</strong>.
              Riconosce automaticamente separatore <code>;</code>, importi come{' '}
              <code>1.234,56</code>, date <code>gg/mm/aaaa</code>, codifiche
              Windows-1252/UTF-8 e righe di intestazione prima della tabella.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#261a17] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <FileText className="h-4 w-4 text-amber-300" />
              <span>File di esempio per provare entrambi i profili</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1.5 rounded-xl bg-[#1b1210]/70 p-2.5">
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
                    className="flex-1 rounded-lg bg-[#f59e0b] px-2.5 py-2 text-[11px] font-bold text-[#1b1210] hover:bg-[#fbbf24]"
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

              <div className="space-y-1.5 rounded-xl bg-[#1b1210]/70 p-2.5">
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
                    className="flex-1 rounded-lg bg-[#f59e0b] px-2.5 py-2 text-[11px] font-bold text-[#1b1210] hover:bg-[#fbbf24]"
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
            <div className="rounded-2xl border border-white/10 bg-[#261a17] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <History className="h-4 w-4 text-[#fbbf24]" />
                <span>Ultime importazioni</span>
              </div>
              {undoToast && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
                  {undoToast}
                </div>
              )}
              <div className="divide-y divide-white/5 rounded-xl bg-[#1b1210]/70">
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

      {/* STEP 2: MAPPATURA VISUALE COLONNE (solo CSV/Excel se richiesta o necessaria) */}
      {step === 'mapping' && rawData && (
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setError(null)
                setStep(previewRows.length > 0 ? 'preview' : 'upload')
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#fbbf24]"
            >
              <ArrowLeft className="h-4 w-4" />
              {previewRows.length > 0 ? 'Torna ai movimenti' : 'Cambia file'}
            </button>
            <span className="max-w-[200px] truncate text-xs text-slate-400">
              {fileName}
            </span>
          </div>

          {mappingNotice && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/15 px-3 py-2.5 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{mappingNotice}</span>
            </div>
          )}

          {/* Tabella visuale diretta del file: tocca il ruolo sopra ogni colonna */}
          <div className="rounded-2xl border border-white/10 bg-[#261a17] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-white">
                  Assegna le colonne guardando i tuoi dati
                </div>
                <div className="text-[11px] text-slate-400">
                  Scegli cosa rappresenta ogni colonna qui sotto
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1b1210] px-2.5 py-1.5 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={skipRows >= 0}
                  onChange={(e) => {
                    if (e.target.checked) {
                      const nextIdx = Math.max(0, rawData.suggestedSkipRows)
                      setSkipRows(nextIdx)
                      applySuggestedMappingForRow(rawData, nextIdx, null)
                    } else {
                      setSkipRows(-1)
                      applySuggestedMappingForRow(rawData, -1, null)
                    }
                  }}
                  className="accent-[#f59e0b]"
                />
                Ha riga titoli
              </label>
            </div>

            {skipRows >= 0 && rawData.rows.length > 2 && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#1b1210]/70 px-3 py-2 text-[11px]">
                <span className="text-slate-400">Riga titoli:</span>
                <select
                  value={skipRows}
                  onChange={(e) => {
                    const idx = Number(e.target.value)
                    setSkipRows(idx)
                    applySuggestedMappingForRow(rawData, idx, null)
                  }}
                  className="max-w-[210px] rounded-lg border border-white/10 bg-[#261a17] px-2 py-1 text-xs text-white"
                >
                  {rawData.rows.slice(0, 15).map((r, idx) => (
                    <option key={idx} value={idx}>
                      Riga {idx + 1}: {r.slice(0, 3).join(' | ').slice(0, 32)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Mini-tabella scorrevole orizzontalmente */}
            {(() => {
              const colCount = Math.max(
                headerRow.length,
                rawData.rows[Math.max(0, skipRows + 1)]?.length ?? 0,
              )
              const sampleStart = skipRows >= 0 ? skipRows + 1 : 0
              const visibleRows = rawData.rows.slice(sampleStart, sampleStart + 5)

              const getRoleForCol = (col: number): string => {
                if (col === dateCol) return 'date'
                if (col === descCol) return 'desc'
                if (amountMode === 'single' && col === amountCol) return 'amount'
                if (amountMode === 'split' && col === expenseCol) return 'expense'
                if (amountMode === 'split' && col === incomeCol) return 'income'
                return 'ignore'
              }

              const setRoleForCol = (col: number, role: string) => {
                if (role === 'date') setDateCol(col)
                else if (role === 'desc') setDescCol(col)
                else if (role === 'amount') {
                  setAmountMode('single')
                  setAmountCol(col)
                } else if (role === 'expense') {
                  setAmountMode('split')
                  setExpenseCol(col)
                  if (incomeCol === col) {
                    setIncomeCol((col + 1) % Math.max(1, colCount))
                  }
                } else if (role === 'income') {
                  setAmountMode('split')
                  setIncomeCol(col)
                  if (expenseCol === col) {
                    setExpenseCol((col + 1) % Math.max(1, colCount))
                  }
                }
              }

              return (
                <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#1b1210]">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-white/10 bg-[#211613]">
                        {Array.from({ length: colCount }, (_, col) => {
                          const role = getRoleForCol(col)
                          const badgeClass =
                            role === 'date'
                              ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                              : role === 'desc'
                                ? 'border-[#f59e0b]/60 bg-[#f59e0b]/20 text-[#fcd34d]'
                                : role === 'amount'
                                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                                  : role === 'expense'
                                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                                    : role === 'income'
                                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                                      : 'border-white/10 bg-white/5 text-slate-400'
                          return (
                            <th
                              key={col}
                              className="min-w-[120px] border-r border-white/5 p-2 align-top last:border-r-0"
                            >
                              <select
                                value={role}
                                onChange={(e) => setRoleForCol(col, e.target.value)}
                                className={`w-full rounded-lg border px-2 py-1 text-[11px] font-bold focus:outline-none ${badgeClass}`}
                              >
                                <option value="ignore">— Ignora</option>
                                <option value="date">Data</option>
                                <option value="desc">Descrizione</option>
                                <option value="amount">Importo (+/-)</option>
                                <option value="expense">Uscite (Dare)</option>
                                <option value="income">Entrate (Avere)</option>
                              </select>
                              {skipRows >= 0 && (
                                <div className="mt-1 truncate font-medium text-slate-400">
                                  {headerRow[col] || `Col. ${col + 1}`}
                                </div>
                              )}
                            </th>
                          )
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {visibleRows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {Array.from({ length: colCount }, (_, col) => (
                            <td
                              key={col}
                              className={`max-w-[160px] truncate border-r border-white/5 px-2 py-1.5 last:border-r-0 ${
                                getRoleForCol(col) === 'ignore'
                                  ? 'text-slate-500'
                                  : 'text-slate-200'
                              }`}
                              title={row[col] ?? ''}
                            >
                              {row[col] || '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            })()}

            {/* Feedback immediato su cosa viene letto */}
            <div
              className={`rounded-xl px-3 py-2 text-xs ${
                liveMappingRows.length > 0
                  ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border border-rose-500/30 bg-rose-500/10 text-rose-200'
              }`}
            >
              {liveMappingRows.length > 0 ? (
                <div>
                  <strong>{liveMappingRows.length} movimenti riconosciuti</strong>
                  {liveMappingRows[0] && (
                    <div className="mt-0.5 truncate text-[11px] text-emerald-100/80">
                      Esempio: {formatShortItalianDate(liveMappingRows[0].date)} ·{' '}
                      {liveMappingRows[0].customName} ·{' '}
                      {formatCurrencyCents(liveMappingRows[0].amountCents, {
                        signedExpense: liveMappingRows[0].type === 'expense',
                        showPlus: liveMappingRows[0].type === 'income',
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <span>
                  Nessun movimento valido con queste colonne: controlla Data e
                  Importo/Uscite-Entrate nella tabella.
                </span>
              )}
            </div>

            {/* Opzioni compatte: formato data e nome profilo */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#1b1210]/70 px-3 py-2">
                <span className="text-[11px] text-slate-400">Formato data</span>
                <select
                  value={dateFormat}
                  onChange={(e) =>
                    setDateFormat(
                      e.target.value as 'DD/MM/YYYY' | 'YYYY-MM-DD',
                    )
                  }
                  className="rounded-lg border border-white/10 bg-[#261a17] px-2 py-1 text-xs text-white"
                >
                  <option value="DD/MM/YYYY">gg/mm/aaaa</option>
                  <option value="YYYY-MM-DD">aaaa-mm-gg</option>
                </select>
              </div>

              <div className="flex items-center gap-2 rounded-xl bg-[#1b1210]/70 px-3 py-1.5">
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Nome conto (es. Banca)"
                  className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none"
                />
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
                    className="max-w-[115px] rounded-lg border border-white/10 bg-[#261a17] px-1.5 py-1 text-[11px] text-white"
                  >
                    {savedMappings.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                    <option value="new">+ Nuovo</option>
                  </select>
                )}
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
                    className="rounded-lg p-1 text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={loading || liveMappingRows.length === 0}
              onClick={() => void handleBuildPreview()}
              className="w-full rounded-2xl bg-[#f59e0b] py-3.5 text-sm font-bold text-[#1b1210] hover:bg-[#fbbf24] disabled:opacity-40"
            >
              Vedi anteprima ({liveMappingRows.length} movimenti)
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: ANTEPRIMA PRIMA DEL SALVATAGGIO */}
      {step === 'preview' && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setStep('upload')
                  setRawData(null)
                  setPreviewRows([])
                  setMatchedProfileName(null)
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" />
                Cambia file
              </button>
              {rawData?.sourceKind !== 'pdf' && (
                <button
                  type="button"
                  onClick={() => setStep('mapping')}
                  className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-[#fcd34d] hover:bg-white/15"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Colonne
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleConfirmImport()}
              disabled={loading || stats.toImport === 0}
              className="rounded-xl bg-[#f59e0b] px-4 py-2 text-xs font-bold text-[#1b1210] disabled:opacity-40"
            >
              Importa {stats.toImport} movimenti
            </button>
          </div>

          {matchedProfileName && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-200">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>
                Profilo riconosciuto: <strong>{matchedProfileName}</strong>
              </span>
            </div>
          )}

          {/* Contatori anteprima */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-[#261a17] p-2.5">
              <div className="text-[10px] text-slate-400">Nuovi</div>
              <div className="text-base font-bold text-[#fcd34d]">
                {stats.toImport}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#261a17] p-2.5">
              <div className="text-[10px] text-slate-400">Duplicati saltati</div>
              <div className="text-base font-bold text-slate-300">
                {stats.duplicates}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#261a17] p-2.5">
              <div className="text-[10px] text-slate-400">Da categorizzare</div>
              <div className="text-base font-bold text-amber-300">
                {stats.uncategorized}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#261a17] p-2.5">
              <div className="text-[10px] text-slate-400">Da ignorare</div>
              <div className="text-base font-bold text-slate-400">
                {stats.ignored}
              </div>
            </div>
          </div>

          {/* Avviso duplicati e giroconti */}
          {stats.duplicates > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#261a17] px-3 py-2 text-xs text-slate-300">
              <span>
                <strong>{stats.duplicates}</strong> moviment
                {stats.duplicates === 1 ? 'o già presente saltato' : 'i già presenti saltati'}
              </span>
              <button
                type="button"
                onClick={() => setShowDuplicates((v) => !v)}
                className="font-medium text-[#fbbf24]"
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
                className="font-medium text-[#fbbf24]"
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
                      ? 'border-white/5 bg-[#211613] opacity-55'
                      : isSelected
                        ? 'border-[#f59e0b] bg-[#31201b]'
                        : 'border-white/10 bg-[#261a17]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      {!row.isDuplicate && (
                        <button
                          type="button"
                          onClick={() => toggleSelect(row.tempId)}
                          className="mt-0.5 text-slate-400 hover:text-[#fbbf24]"
                        >
                          {isSelected ? (
                            <CheckSquare className="h-4 w-4 text-[#fbbf24]" />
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
                            <span className="rounded bg-[#f59e0b]/20 px-1.5 py-0.5 text-[10px] text-[#fcd34d]">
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
                          className="mt-1 w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold text-white hover:border-white/10 focus:border-[#f59e0b] focus:bg-[#1b1210] focus:outline-none"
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
                          className="w-full rounded-lg border border-white/10 bg-[#1b1210] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#f59e0b] focus:outline-none"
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
            <div className="fixed inset-x-4 bottom-20 z-30 mx-auto flex max-w-lg items-center justify-between gap-2 rounded-2xl border border-[#f59e0b]/40 bg-[#31201b] p-3 shadow-2xl">
              <span className="text-xs font-semibold text-white">
                {selectedIds.length} selezionat
                {selectedIds.length === 1 ? 'o' : 'i'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openCategoryPicker(selectedIds)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#f59e0b] px-3 py-2 text-xs font-bold text-[#1b1210]"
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
        <div className="space-y-4 rounded-3xl border border-emerald-500/30 bg-[#261a17] p-6 text-center">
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
              className="rounded-2xl bg-[#f59e0b] py-3 text-sm font-bold text-[#1b1210]"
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
            className="text-xs text-[#fbbf24] hover:underline"
          >
            Importa un altro file
          </button>
        </div>
      )}

      {/* MODALE CATEGORIA IN ANTEPRIMA */}
      {pickerTargetIds && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#261a17] p-5 pb-7 sm:rounded-3xl">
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

            {pickerError && (
              <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                {pickerError}
              </div>
            )}

            {pickerHasMixedTypes ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/15 p-3 text-xs text-amber-200">
                Hai selezionato sia Uscite che Entrate: seleziona solo righe
                dello stesso tipo.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-400">
                    {pickerFlowKind === 'expense' ? 'Uscite' : 'Entrate'}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingCatMode(
                          creatingCatMode === 'macro' ? 'none' : 'macro',
                        )
                        setNewCatName('')
                        setPickerError(null)
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-medium text-[#fbbf24] hover:bg-white/10"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      Nuova macro
                    </button>
                    {pickerMacros.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingCatMode(
                            creatingCatMode === 'sub' ? 'none' : 'sub',
                          )
                          setNewCatParentId(pickerCatId ?? pickerMacros[0].id)
                          setNewCatName('')
                          setPickerError(null)
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/10"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Nuova sottocat.
                      </button>
                    )}
                  </div>
                </div>

                {creatingCatMode !== 'none' && (
                  <div className="space-y-2 rounded-xl border border-[#f59e0b]/35 bg-[#1b1210] p-3">
                    <div className="text-[11px] font-semibold text-[#fbbf24]">
                      {creatingCatMode === 'macro'
                        ? 'Nuova macrocategoria'
                        : 'Nuova sottocategoria'}
                    </div>
                    {creatingCatMode === 'sub' && (
                      <select
                        value={
                          newCatParentId ||
                          pickerCatId ||
                          pickerMacros[0]?.id ||
                          ''
                        }
                        onChange={(e) => setNewCatParentId(e.target.value)}
                        className="w-full rounded-lg border border-white/10 bg-[#261a17] px-2.5 py-2 text-xs text-white"
                      >
                        {pickerMacros.map((m) => (
                          <option key={m.id} value={m.id}>
                            In: {m.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newCatName}
                        onChange={(e) => setNewCatName(e.target.value)}
                        placeholder={
                          creatingCatMode === 'macro'
                            ? 'Es. Fast Food, Salute...'
                            : "Es. McDonald's, Farmacia..."
                        }
                        className="flex-1 rounded-lg border border-white/10 bg-[#261a17] px-2.5 py-2 text-xs text-white focus:border-[#f59e0b] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCreateCategoryInPicker()}
                        className="rounded-lg bg-[#f59e0b] px-3 py-2 text-xs font-bold text-[#1b1210]"
                      >
                        Crea
                      </button>
                    </div>
                    {creatingCatMode === 'macro' && (
                      <div className="flex flex-wrap gap-1.5">
                        {CATEGORY_COLOR_PALETTE.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setNewCatColor(c)}
                            style={{ backgroundColor: c }}
                            className={`h-5 w-5 rounded-full ${
                              newCatColor === c
                                ? 'ring-2 ring-white'
                                : 'opacity-70'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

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
                          ? 'bg-white/15 text-white ring-1 ring-[#f59e0b]'
                          : 'bg-[#1b1210] text-slate-300'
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

                {pickerCatId && (
                  <div className="rounded-xl border border-white/10 bg-[#1b1210]/70 p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-slate-400">
                        Sottocategoria (opzionale):
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingCatMode('sub')
                          setNewCatParentId(pickerCatId)
                          setNewCatName('')
                          setPickerError(null)
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#fbbf24] hover:underline"
                      >
                        <Plus className="h-3 w-3" />
                        Aggiungi sottocategoria
                      </button>
                    </div>
                    {(subsByParent.get(pickerCatId) ?? []).length > 0 ? (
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
                                ? 'bg-[#f59e0b]/25 text-[#fcd34d] ring-1 ring-[#f59e0b]'
                                : 'bg-white/5 text-slate-300'
                            }`}
                          >
                            {s.name}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500">
                        Nessuna sottocategoria ancora: puoi aggiungerla qui sopra.
                      </div>
                    )}
                  </div>
                )}

                {pickerCatId && (
                  <div className="rounded-xl border border-white/10 bg-[#1b1210]/60 p-2.5 space-y-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                      <input
                        type="checkbox"
                        checked={saveRuleOnApply}
                        onChange={(e) => setSaveRuleOnApply(e.target.checked)}
                        className="accent-[#f59e0b]"
                      />
                      <span>
                        Crea regola automatica e applica alle simili qui
                      </span>
                    </label>
                    {saveRuleOnApply && (
                      <div className="space-y-1">
                        <input
                          type="text"
                          value={pickerRulePattern}
                          onChange={(e) => setPickerRulePattern(e.target.value)}
                          placeholder="Parola da riconoscere (es. mcdonald)"
                          className="w-full rounded-lg border border-white/10 bg-[#261a17] px-2.5 py-1.5 text-xs text-white focus:border-[#f59e0b] focus:outline-none"
                        />
                        {matchingPreviewForRuleCount > 0 && (
                          <div className="text-[11px] text-[#fcd34d]">
                            Applicherà questa categoria anche ad altr
                            {matchingPreviewForRuleCount === 1 ? 'a' : 'e'}{' '}
                            <strong>{matchingPreviewForRuleCount}</strong> rig
                            {matchingPreviewForRuleCount === 1 ? 'a' : 'he'}{' '}
                            simili in anteprima.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleApplyPicker()}
                  className="w-full rounded-2xl bg-[#f59e0b] py-3 text-sm font-bold text-[#1b1210]"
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
