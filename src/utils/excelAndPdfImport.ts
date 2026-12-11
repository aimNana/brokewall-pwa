import {
  detectHeaderRowIndex,
  parseItalianDateToIso,
  parseSignedItalianAmount,
  type RawTableData,
} from './statementParser'

function formatCellValue(cell: unknown): string {
  if (cell === null || cell === undefined) return ''
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    const d = String(cell.getDate()).padStart(2, '0')
    const m = String(cell.getMonth() + 1).padStart(2, '0')
    const y = cell.getFullYear()
    return `${d}/${m}/${y}`
  }
  return String(cell).trim()
}

export async function parseExcelBuffer(buffer: ArrayBuffer): Promise<RawTableData> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  const firstSheetName = workbook.SheetNames[0]
  if (!firstSheetName) {
    throw new Error('Il file Excel non contiene fogli di lavoro.')
  }
  const sheet = workbook.Sheets[firstSheetName]
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  })

  const rows = rawRows
    .map((row) => (Array.isArray(row) ? row.map(formatCellValue) : []))
    .filter((row) => row.some((c) => c !== ''))

  if (rows.length < 2) {
    throw new Error('Il foglio Excel sembra vuoto o non contiene movimenti.')
  }

  return {
    rows,
    delimiter: ';',
    encoding: 'utf-8',
    suggestedSkipRows: detectHeaderRowIndex(rows),
  }
}

export interface PdfTextToken {
  x: number
  right: number
  y: number
  str: string
}

interface PdfLine {
  y: number
  tokens: PdfTextToken[]
  text: string
}

interface PdfColumnHeaders {
  tableMinX: number
  dateMaxX: number
  descMinX: number
  amountMinX: number
  splitBoundaryX: number | null
  headerBottomY: number
}

const PDF_AMOUNT_RE =
  /^([+-]?\s*(?:\d{1,3}(?:\.\d{3})*|\d+),\d{2}\s*[+-]?)\s*€?$/
const PDF_DATE_RE = /^\d{1,2}\/\d{1,2}\/\d{4}$/
const PDF_SKIP_LINE_RE =
  /^(?:Rif\. interni:|ESTRATTO CONTO N\.|A QUALE PERIODO|AI MOVIMENTI|QUALI SONO TUTTI I MOVIMENTI|Pag\.\s*\d+\s+di\s+\d+|Banca Nazionale del Lavoro|coordinamento del socio|interbancario di tutela|Imposta di bollo, ove dovuta|AQTMPL\d*|\d+\.\d+|ver\.|-)$/i
const PDF_STOP_SECTION_RE =
  /(?:SALDO FINALE|RIASSUNTO SCALARE|DESCRIZIONE DELLE COMPETENZE|QUALI SONO,\s*IN SINTESI|ELENCO OPERAZIONI CON VALUTA ANTERGATA|INTERESSI NETTI A FAVORE)/i

function groupTokensIntoLines(tokens: PdfTextToken[]): PdfLine[] {
  const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: { y: number; tokens: PdfTextToken[] }[] = []

  for (const tok of sorted) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(last.y - tok.y) <= 3.5) {
      last.tokens.push(tok)
    } else {
      lines.push({ y: tok.y, tokens: [tok] })
    }
  }

  return lines.map((l) => {
    const lineTokens = [...l.tokens].sort((a, b) => a.x - b.x)
    return {
      y: l.y,
      tokens: lineTokens,
      text: lineTokens
        .map((t) => t.str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    }
  })
}

function detectColumnHeadersOnPage(lines: PdfLine[]): PdfColumnHeaders | null {
  for (let i = 0; i < lines.length; i++) {
    const baseLine = lines[i]
    // Raggruppa righe d'intestazione multi-riga entro ~42pt di altezza
    const bandTokens: PdfTextToken[] = []
    let minBandY = baseLine.y
    for (let j = i; j < lines.length && baseLine.y - lines[j].y <= 42; j++) {
      bandTokens.push(...lines[j].tokens)
      minBandY = lines[j].y
    }

    const expTok = bandTokens.find((t) =>
      /^(?:uscit[ae]|dare|addebiti)$/i.test(t.str),
    )
    const incTok = bandTokens.find((t) =>
      /^(?:entrat[ae]|avere|accrediti)$/i.test(t.str),
    )
    if (!expTok || !incTok) continue

    // Verifica che sia una tabella movimenti (con intestazioni di data/operazione), non solo competenze
    const bandText = bandTokens
      .map((t) => t.str)
      .join(' ')
      .toLowerCase()
    const looksLikeMovementHeader =
      bandText.includes('data') ||
      bandText.includes('operazione') ||
      bandText.includes('descrizione') ||
      bandText.includes('caus')
    if (!looksLikeMovementHeader) continue

    const descTok = bandTokens.find((t) =>
      /^(?:la seguente|operazione|descrizione|causale|dettagli)$/i.test(t.str),
    )
    const valutaTok = bandTokens.find((t) =>
      /^(?:decorrenza|valuta|dalla data)$/i.test(t.str),
    )
    const leftDataTok = bandTokens.find((t) =>
      /^(?:la banca ha|data contabile|contabile|data)$/i.test(t.str),
    )

    const expRight = expTok.right > expTok.x ? expTok.right : expTok.x + 25
    const incRight = incTok.right > incTok.x ? incTok.right : incTok.x + 30

    return {
      tableMinX: leftDataTok ? Math.max(35, leftDataTok.x - 10) : 35,
      dateMaxX: valutaTok ? valutaTok.x + 70 : 185,
      descMinX: descTok ? descTok.x - 10 : 205,
      amountMinX: Math.min(expTok.x, incTok.x) - 25,
      splitBoundaryX: (expRight + incRight) / 2,
      headerBottomY: minBandY - 4,
    }
  }
  return null
}

function formatCentsSigned(amountCents: number, isExpense: boolean): string {
  const num = (amountCents / 100).toFixed(2).replace('.', ',')
  return isExpense ? `-${num}` : `+${num}`
}

/**
 * Estrae movimenti da pagine PDF testuali usando coordinate X/Y.
 * Supporta sia estratti conto multi-riga con colonne separate Uscite/Entrate (es. BNL)
 * sia estratti conto semplici a riga singola con importo segnato.
 */
export function extractTransactionsFromPdfPages(
  pagesTokens: PdfTextToken[][],
): string[][] {
  const rows: string[][] = []
  let activeHeaders: PdfColumnHeaders | null = null
  let pending: {
    date: string
    descParts: string[]
    signedAmount: string
  } | null = null
  let stoppedAllTables = false

  const flushPending = () => {
    if (!pending) return
    const desc = pending.descParts
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (desc && !/\bSALDO INIZIALE\b/i.test(desc)) {
      rows.push([pending.date, desc, pending.signedAmount])
    }
    pending = null
  }

  // Pass 1: tabelle strutturate con colonne Uscite/Entrate
  for (const pageTokens of pagesTokens) {
    if (stoppedAllTables) break
    const lines = groupTokensIntoLines(pageTokens)
    const pageHeaders = detectColumnHeadersOnPage(lines)
    if (pageHeaders) {
      activeHeaders = pageHeaders
    }
    if (!activeHeaders) continue

    const hdr = pageHeaders ?? activeHeaders

    for (const line of lines) {
      if (line.y >= hdr.headerBottomY) continue
      if (line.y < 65) continue

      const rowTokens = line.tokens.filter((t) => t.x >= hdr.tableMinX)
      if (rowTokens.length === 0) continue
      const rowText = rowTokens
        .map((t) => t.str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (!rowText || PDF_SKIP_LINE_RE.test(rowText)) continue

      if (PDF_STOP_SECTION_RE.test(rowText)) {
        flushPending()
        stoppedAllTables = true
        break
      }

      if (/\bSALDO INIZIALE\b/i.test(rowText)) {
        flushPending()
        continue
      }

      const firstTok = rowTokens[0]
      const startsWithDate = firstTok && PDF_DATE_RE.test(firstTok.str)
      const amountTok = [...rowTokens]
        .reverse()
        .find((t) => t.x >= hdr.amountMinX && PDF_AMOUNT_RE.test(t.str))

      if (startsWithDate && amountTok) {
        const isoDate = parseItalianDateToIso(firstTok.str, 'DD/MM/YYYY')
        const parsedAmount = parseSignedItalianAmount(amountTok.str)
        if (!isoDate || !parsedAmount) continue

        flushPending()

        const rightEdge =
          amountTok.right > amountTok.x ? amountTok.right : amountTok.x
        const isExpense =
          hdr.splitBoundaryX !== null
            ? rightEdge <= hdr.splitBoundaryX
            : parsedAmount.type === 'expense'

        // Estrai solo i token della colonna descrizione (escludendo data valuta, causale ABI e importo)
        const descTokens = rowTokens.filter((t) => {
          if (t === firstTok || t === amountTok) return false
          if (t.x >= hdr.amountMinX) return false
          if (t.x < hdr.descMinX) return false
          return true
        })
        const mainDesc = descTokens
          .map((t) => t.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()

        pending = {
          date: firstTok.str,
          descParts: mainDesc ? [mainDesc] : [],
          signedAmount: formatCentsSigned(parsedAmount.amountCents, isExpense),
        }
      } else if (pending && !startsWithDate && !amountTok) {
        // Riga di dettaglio sotto al movimento (es. "esercente GOOGLE*GOOGLE ONE", "per STIPENDIO...")
        const detailTokens = rowTokens.filter(
          (t) => t.x >= hdr.descMinX - 8 && t.x < hdr.amountMinX,
        )
        const detailText = detailTokens
          .map((t) => t.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
        if (detailText) {
          pending.descParts.push(detailText)
        }
      }
    }
  }

  flushPending()
  if (rows.length > 0) return rows

  // Pass 2 (fallback): PDF semplici a riga singola (data + descrizione + importo con segno)
  for (const pageTokens of pagesTokens) {
    const lines = groupTokensIntoLines(pageTokens)
    for (const line of lines) {
      if (PDF_STOP_SECTION_RE.test(line.text)) continue
      const match = line.text.match(
        /^(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s+(.+?)\s+([+-]?\s*(?:\d{1,3}(?:\.\d{3})*|\d+),\d{2}\s*[+-]?)\s*€?$/,
      )
      if (!match) continue
      const isoDate = parseItalianDateToIso(match[1], 'DD/MM/YYYY')
      const desc = match[2].trim()
      const amount = parseSignedItalianAmount(match[3])
      if (isoDate && desc && amount && !/\bSALDO INIZIALE\b/i.test(desc)) {
        rows.push([
          match[1],
          desc,
          formatCentsSigned(amount.amountCents, amount.type === 'expense'),
        ])
      }
    }
  }

  return rows
}

/**
 * Tentativo opzionale di lettura PDF testuale (offline nel browser).
 * Se il PDF è scansionato o il formato non è tabellare/affidabile,
 * lancia un errore esplicito senza inventare movimenti.
 */
export async function parsePdfBuffer(buffer: ArrayBuffer): Promise<RawTableData> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url'))
    .default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise
  const pagesTokens: PdfTextToken[][] = []
  let totalTextItems = 0

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const tokens: PdfTextToken[] = []

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue
      totalTextItems++
      const x = item.transform[4]
      const width = 'width' in item && typeof item.width === 'number' ? item.width : 0
      tokens.push({
        x,
        right: x + width,
        y: item.transform[5],
        str: item.str.trim(),
      })
    }
    pagesTokens.push(tokens)
  }

  if (totalTextItems === 0) {
    throw new Error(
      'Questo PDF sembra una scansione (solo immagini, nessun testo leggibile). Esporta invece il file CSV o Excel dal tuo home banking.',
    )
  }

  const extractedRows = extractTransactionsFromPdfPages(pagesTokens)

  if (extractedRows.length === 0) {
    throw new Error(
      'Non sono riuscita a riconoscere con sicurezza le righe (data + descrizione + importo) in questo PDF. Per evitare errori, usa l’esportazione CSV o Excel della banca.',
    )
  }

  return {
    rows: [['Data', 'Descrizione', 'Importo'], ...extractedRows],
    delimiter: ';',
    encoding: 'utf-8',
    suggestedSkipRows: 0,
    sourceKind: 'pdf',
  }
}
