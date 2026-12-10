import Papa from 'papaparse'
import type { FlowKind, ImportMapping, Rule } from '../db/types'
import { buildDedupKey } from './quickEntry'
import { findMatchingRule } from './rulesEngine'

export interface RawTableData {
  rows: string[][]
  delimiter: ';' | ',' | '\t'
  encoding: 'utf-8' | 'windows-1252'
  suggestedSkipRows: number
}

export interface ParsedPreviewRow {
  tempId: string
  rowNumber: number
  date: string
  originalDescription: string
  customName: string
  note: string
  amountCents: number
  type: FlowKind
  categoryId: string | null
  subcategoryId: string | null
  status: 'categorized' | 'uncategorized' | 'ignored'
  dedupKey: string
  isDuplicate: boolean
  isLikelyTransfer: boolean
  matchedRulePattern: string | null
}

export function decodeTextBuffer(buffer: ArrayBuffer): {
  text: string
  encoding: 'utf-8' | 'windows-1252'
} {
  const bytes = new Uint8Array(buffer)

  // UTF-8 BOM
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    return {
      text: new TextDecoder('utf-8').decode(bytes.subarray(3)),
      encoding: 'utf-8',
    }
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { text, encoding: 'utf-8' }
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(bytes),
      encoding: 'windows-1252',
    }
  }
}

export function detectCsvDelimiter(text: string): ';' | ',' | '\t' {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 25)

  const candidates: (';' | ',' | '\t')[] = [';', ',', '\t']
  let best: ';' | ',' | '\t' = ';'
  let bestScore = -1

  for (const delim of candidates) {
    let score = 0
    for (const line of lines) {
      let inQuotes = false
      let count = 0
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]
        if (ch === '"') inQuotes = !inQuotes
        else if (!inQuotes && ch === delim) count++
      }
      if (count >= 2) score += count
    }
    if (score > bestScore) {
      bestScore = score
      best = delim
    }
  }

  return best
}

const HEADER_KEYWORDS = [
  'data',
  'valuta',
  'operazione',
  'contabile',
  'descrizione',
  'causale',
  'dettagli',
  'movimento',
  'importo',
  'entrate',
  'uscite',
  'dare',
  'avere',
  'addebiti',
  'accrediti',
]

export function detectHeaderRowIndex(rows: string[][]): number {
  const limit = Math.min(rows.length, 25)
  for (let i = 0; i < limit; i++) {
    const row = rows[i]
    const nonEmpty = row.filter((c) => c.trim() !== '')
    if (nonEmpty.length < 3) continue
    const joined = nonEmpty.join(' ').toLowerCase()
    const hits = HEADER_KEYWORDS.filter((kw) => joined.includes(kw)).length
    if (hits >= 2) return i
  }
  return 0
}

export function parseCsvBuffer(buffer: ArrayBuffer): RawTableData {
  const { text, encoding } = decodeTextBuffer(buffer)
  const delimiter = detectCsvDelimiter(text)

  const parsed = Papa.parse<string[]>(text, {
    delimiter,
    skipEmptyLines: false,
  })

  const rows = (parsed.data ?? [])
    .map((row) => row.map((cell) => String(cell ?? '').trim()))
    .filter((row) => row.some((c) => c !== ''))

  return {
    rows,
    delimiter,
    encoding,
    suggestedSkipRows: detectHeaderRowIndex(rows),
  }
}

export function guessColumnMapping(
  headers: string[],
  sampleRows: string[][],
): Omit<ImportMapping, 'id' | 'name' | 'lastUsedAt'> {
  const lower = headers.map((h) => h.toLowerCase().trim())

  const findCol = (keywords: string[], fallback = 0): number => {
    const idx = lower.findIndex((h) => keywords.some((kw) => h.includes(kw)))
    return idx >= 0 ? idx : fallback
  }

  const dateCol = findCol(['data contabile', 'data operazione', 'data', 'date'], 0)
  const descCol = findCol(
    ['descrizione', 'causale', 'dettagli', 'movimento', 'beneficiario', 'oggetto'],
    Math.min(1, Math.max(0, headers.length - 1)),
  )

  const incomeColIdx = lower.findIndex((h) =>
    ['entrate', 'avere', 'accrediti', 'entrata'].some((kw) => h.includes(kw)),
  )
  const expenseColIdx = lower.findIndex((h) =>
    ['uscite', 'dare', 'addebiti', 'uscita'].some((kw) => h.includes(kw)),
  )

  const isSplit = incomeColIdx >= 0 && expenseColIdx >= 0
  const amountColIdx = lower.findIndex((h) =>
    ['importo', 'ammontare', 'valore', 'amount'].some((kw) => h.includes(kw)),
  )

  // Verifica formato data dai primi campioni
  let dateFormat: 'DD/MM/YYYY' | 'YYYY-MM-DD' = 'DD/MM/YYYY'
  for (const row of sampleRows.slice(0, 5)) {
    const val = (row[dateCol] ?? '').trim()
    if (/^\d{4}-\d{2}-\d{2}/.test(val)) {
      dateFormat = 'YYYY-MM-DD'
      break
    }
  }

  return {
    delimiter: ';',
    encoding: 'utf-8',
    skipRows: 0,
    dateCol,
    descCol,
    amountMode: isSplit ? 'split' : 'single',
    amountCol: isSplit
      ? null
      : amountColIdx >= 0
        ? amountColIdx
        : Math.min(2, Math.max(0, headers.length - 1)),
    incomeCol: isSplit ? incomeColIdx : null,
    expenseCol: isSplit ? expenseColIdx : null,
    dateFormat,
  }
}

export function parseItalianDateToIso(
  raw: string | number | Date,
  preferredFormat: 'DD/MM/YYYY' | 'YYYY-MM-DD' = 'DD/MM/YYYY',
): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear()
    const m = String(raw.getMonth() + 1).padStart(2, '0')
    const d = String(raw.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    // Numero seriale Excel (base 1899-12-30)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000
    const dt = new Date(utcMs)
    const y = dt.getUTCFullYear()
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
    const d = String(dt.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  const text = String(raw ?? '').trim().split(/\s+/)[0] ?? ''
  if (!text) return null

  const isoMatch = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (isoMatch) {
    const [, y, m, d] = isoMatch
    return validateYmd(Number(y), Number(m), Number(d))
  }

  const dmyMatch = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/)
  if (dmyMatch) {
    const a = Number(dmyMatch[1])
    const b = Number(dmyMatch[2])
    let y = Number(dmyMatch[3])
    if (y < 100) y += 2000

    if (preferredFormat === 'YYYY-MM-DD' && a <= 12 && b > 12) {
      return validateYmd(y, a, b)
    }
    return validateYmd(y, b, a)
  }

  return null
}

function validateYmd(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function parseSignedItalianAmount(
  raw: string | number,
): { amountCents: number; type: FlowKind } | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw === 0) return null
    const cents = Math.round(Math.abs(raw) * 100)
    if (cents <= 0) return null
    return { amountCents: cents, type: raw < 0 ? 'expense' : 'income' }
  }

  let s = String(raw ?? '').replace(/[€$\s\u00a0]/g, '').trim()
  if (!s) return null

  let isNegative = false
  if (s.startsWith('(') && s.endsWith(')')) {
    isNegative = true
    s = s.slice(1, -1)
  } else if (s.startsWith('-')) {
    isNegative = true
    s = s.slice(1)
  } else if (s.endsWith('-')) {
    isNegative = true
    s = s.slice(0, -1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  } else if (s.endsWith('+')) {
    s = s.slice(0, -1)
  }

  if (!s) return null

  const hasComma = s.includes(',')
  const hasDot = s.includes('.')
  let normalized = s

  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      normalized = s.replace(/\./g, '').replace(',', '.')
    } else {
      normalized = s.replace(/,/g, '')
    }
  } else if (hasComma) {
    normalized = s.replace(',', '.')
  } else if (hasDot) {
    const parts = s.split('.')
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      normalized = parts.join('')
    }
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null
  const num = Number(normalized)
  if (!Number.isFinite(num) || num <= 0) return null

  return {
    amountCents: Math.round(num * 100),
    type: isNegative ? 'expense' : 'income',
  }
}

const TRANSFER_HINTS = [
  'giroconto',
  'giro interno',
  'ricarica carta',
  'trasferimento tra',
  'trasferimento interno',
  'ricarica prepagata',
  'spostamento fondi',
]

export function detectLikelyTransfer(description: string): boolean {
  const lower = description.toLowerCase()
  return TRANSFER_HINTS.some((hint) => lower.includes(hint))
}

export function buildPreviewRows(
  rows: string[][],
  mapping: Pick<
    ImportMapping,
    | 'skipRows'
    | 'dateCol'
    | 'descCol'
    | 'amountMode'
    | 'amountCol'
    | 'incomeCol'
    | 'expenseCol'
    | 'dateFormat'
  >,
  rules: Rule[],
  existingDedupCounts: Map<string, number>,
): ParsedPreviewRow[] {
  const dataRows = rows.slice(mapping.skipRows + 1)
  const seenInFile = new Map<string, number>()
  const result: ParsedPreviewRow[] = []

  dataRows.forEach((row, idx) => {
    const dateRaw = row[mapping.dateCol] ?? ''
    const date = parseItalianDateToIso(dateRaw, mapping.dateFormat)
    if (!date) return

    const origDesc = (row[mapping.descCol] ?? '').trim()
    if (!origDesc) return

    let amountCents: number | null = null
    let type: FlowKind = 'expense'

    if (mapping.amountMode === 'single' && mapping.amountCol !== null) {
      const parsed = parseSignedItalianAmount(row[mapping.amountCol] ?? '')
      if (!parsed) return
      amountCents = parsed.amountCents
      type = parsed.type
    } else if (mapping.amountMode === 'split') {
      const expRaw =
        mapping.expenseCol !== null ? (row[mapping.expenseCol] ?? '') : ''
      const incRaw =
        mapping.incomeCol !== null ? (row[mapping.incomeCol] ?? '') : ''

      const parsedExp = parseSignedItalianAmount(expRaw)
      const parsedInc = parseSignedItalianAmount(incRaw)

      if (parsedExp && !parsedInc) {
        amountCents = parsedExp.amountCents
        type = 'expense'
      } else if (parsedInc && !parsedExp) {
        amountCents = parsedInc.amountCents
        type = 'income'
      } else if (parsedExp && parsedInc) {
        // Riga anomala con entrambi: prendi il maggiore
        if (parsedExp.amountCents >= parsedInc.amountCents) {
          amountCents = parsedExp.amountCents
          type = 'expense'
        } else {
          amountCents = parsedInc.amountCents
          type = 'income'
        }
      } else {
        return
      }
    }

    if (!amountCents) return

    const dedupKey = buildDedupKey(date, type, amountCents, origDesc)
    const existingCount = existingDedupCounts.get(dedupKey) ?? 0
    const fileSeen = seenInFile.get(dedupKey) ?? 0
    seenInFile.set(dedupKey, fileSeen + 1)
    const isDuplicate = fileSeen < existingCount

    const matchedRule = findMatchingRule(origDesc, type, rules)
    const isLikelyTransfer = detectLikelyTransfer(origDesc)

    result.push({
      tempId: `imp-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      rowNumber: mapping.skipRows + 2 + idx,
      date,
      originalDescription: origDesc,
      customName: origDesc,
      note: '',
      amountCents,
      type,
      categoryId: matchedRule?.categoryId ?? null,
      subcategoryId: matchedRule?.subcategoryId ?? null,
      status: matchedRule ? 'categorized' : 'uncategorized',
      dedupKey,
      isDuplicate,
      isLikelyTransfer,
      matchedRulePattern: matchedRule?.pattern ?? null,
    })
  })

  return result
}
