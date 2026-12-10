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
  const extractedRows: string[][] = []
  let totalTextItems = 0

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const lineBuckets = new Map<number, { x: number; str: string }[]>()

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue
      totalTextItems++
      const yKey = Math.round(item.transform[5] / 4) * 4
      const x = item.transform[4]
      const arr = lineBuckets.get(yKey) ?? []
      arr.push({ x, str: item.str.trim() })
      lineBuckets.set(yKey, arr)
    }

    const sortedYs = [...lineBuckets.keys()].sort((a, b) => b - a)
    for (const y of sortedYs) {
      const items = (lineBuckets.get(y) ?? []).sort((a, b) => a.x - b.x)
      const lineText = items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim()

      // Cerca righe che iniziano con una data italiana e terminano con un importo
      const match = lineText.match(
        /^(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s+(.+?)\s+([+-]?\s*(?:\d{1,3}(?:\.\d{3})*|\d+),\d{2}\s*[+-]?)\s*€?$/,
      )
      if (!match) continue

      const isoDate = parseItalianDateToIso(match[1], 'DD/MM/YYYY')
      const desc = match[2].trim()
      const amount = parseSignedItalianAmount(match[3])
      if (isoDate && desc && amount) {
        const signed =
          amount.type === 'expense'
            ? `-${(amount.amountCents / 100).toFixed(2).replace('.', ',')}`
            : `+${(amount.amountCents / 100).toFixed(2).replace('.', ',')}`
        extractedRows.push([match[1], desc, signed])
      }
    }
  }

  if (totalTextItems === 0) {
    throw new Error(
      'Questo PDF sembra una scansione (solo immagini, nessun testo leggibile). Esporta invece il file CSV o Excel dal tuo home banking.',
    )
  }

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
  }
}
