/**
 * Formatta un importo in centesimi nello standard italiano: "1.234,56 €".
 */
export function formatCurrencyCents(
  cents: number,
  options: { showPlus?: boolean; signedExpense?: boolean } = {},
): string {
  const absCents = Math.abs(Math.round(cents))
  const euros = Math.floor(absCents / 100)
  const decimals = String(absCents % 100).padStart(2, '0')
  const groupedEuros = String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

  let prefix = ''
  if (cents < 0 || options.signedExpense) {
    prefix = '-'
  } else if (options.showPlus && cents > 0) {
    prefix = '+'
  }

  return `${prefix}${groupedEuros},${decimals} €`
}

/**
 * Converte una stringa importo italiana o standard (es. "1.234,56", "15,5", "15.50", "15")
 * in centesimi interi positivi. Restituisce null se non valida.
 */
export function parseItalianAmountToCents(raw: string): number | null {
  const cleaned = raw.replace(/[€\s]/g, '').replace(/^[+-]/, '').trim()
  if (!cleaned) return null

  let normalized = cleaned
  const hasComma = cleaned.includes(',')
  const hasDot = cleaned.includes('.')

  if (hasComma && hasDot) {
    // Es. "1.234,56" -> rimuove separatore migliaia '.', sostituisce ',' con '.'
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.')
    } else {
      // Es. "1,234.56"
      normalized = cleaned.replace(/,/g, '')
    }
  } else if (hasComma) {
    // Es. "15,50" -> "15.50"
    normalized = cleaned.replace(',', '.')
  } else if (hasDot) {
    // Es. "1.234" (migliaia) vs "15.50" (decimali)
    const parts = cleaned.split('.')
    if (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1) {
      normalized = parts.join('')
    } else if (parts.length > 2) {
      normalized = parts.join('')
    }
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null
  }

  const parsed = Number(normalized)
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return Math.round(parsed * 100)
}

export function getTodayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const ITALIAN_MONTHS_SHORT = [
  'gen',
  'feb',
  'mar',
  'apr',
  'mag',
  'giu',
  'lug',
  'ago',
  'set',
  'ott',
  'nov',
  'dic',
]

export function formatShortItalianDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const monthName = ITALIAN_MONTHS_SHORT[m - 1] ?? ''
  return `${d} ${monthName} ${y}`
}
