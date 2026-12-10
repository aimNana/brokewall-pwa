import type { FlowKind, Rule } from '../db/types'

const BANK_STOP_WORDS = new Set([
  'pagamento',
  'pag',
  'pos',
  'carta',
  'bancomat',
  'contactless',
  'addebito',
  'sdd',
  'sepa',
  'rid',
  'bonifico',
  'disposto',
  'favore',
  'presso',
  'filiale',
  'milano',
  'roma',
  'torino',
  'napoli',
  'bologna',
  'firenze',
  'genova',
  'venezia',
  'palermo',
  'bari',
  'italia',
  'it',
  'eur',
  'euro',
  'data',
  'valuta',
  'operazione',
  'nr',
  'num',
  'cod',
  'ref',
  'rif',
  'transazione',
  'acquisto',
  'spesa',
  'vostro',
  'nostro',
  'spa',
  'srl',
  'srls',
  'sas',
  'snc',
  'ltd',
  'gmbh',
  'inc',
  'com',
  'net',
  'org',
  'www',
  'http',
  'https',
  'visa',
  'mastercard',
  'nexi',
  'maestro',
  'vpay',
  'applepay',
  'googlepay',
  'apple',
  'pay',
  'mktp',
  'eu',
  'lux',
  'lu',
  'de',
  'uk',
  'ie',
  'nl',
  'bill',
  'online',
  'shop',
  'store',
  'punto',
  'vendita',
  'cassa',
  'ricarica',
  'prelievo',
  'commissioni',
  'canone',
  'fattura',
  'utenza',
  'di',
  'da',
  'del',
  'della',
  'dello',
  'dei',
  'degli',
  'delle',
  'per',
  'con',
  'in',
  'su',
  'il',
  'lo',
  'la',
  'i',
  'gli',
  'le',
  'e',
  'ed',
  'al',
  'alla',
])

/**
 * Normalizza una descrizione bancaria o nome movimento per il confronto con le regole:
 * - minuscolo senza accenti
 * - rimuove punteggiatura rumorosa
 * - se keepDigits = false, rimuove numeri e codici alfanumerici con cifre
 */
export function normalizeTextForRule(text: string, keepDigits = false): string {
  const lowered = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

  if (!lowered) return ''

  const tokens = lowered.split(/\s+/).filter((token) => {
    if (!token) return false
    if (!keepDigits && /\d/.test(token)) return false
    return true
  })

  return tokens.join(' ')
}

/**
 * Verifica se una singola regola combacia con una descrizione.
 * Per pattern corti a singola parola (<= 3 caratteri, es. "tim", "bar", "eni", "md")
 * usa il match su parola intera per evitare falsi positivi ("ultimo", "barilla").
 */
export function doesRuleMatch(description: string, pattern: string): boolean {
  const patternHasDigits = /\d/.test(pattern)
  const normPattern = normalizeTextForRule(pattern, patternHasDigits)
  if (!normPattern) return false

  const normDesc = normalizeTextForRule(description, patternHasDigits)
  if (!normDesc) return false

  const isSingleShortWord = !normPattern.includes(' ') && normPattern.length <= 3
  if (isSingleShortWord) {
    const words = normDesc.split(' ')
    return words.includes(normPattern)
  }

  return normDesc.includes(normPattern)
}

/**
 * Trova la prima regola attiva (in ordine di priorità crescente) che combacia
 * con la descrizione e il tipo (Uscita / Entrata).
 */
export function findMatchingRule(
  description: string,
  kind: FlowKind,
  rules: Rule[],
): Rule | null {
  const sorted = [...rules]
    .filter((r) => r.enabled && r.kind === kind)
    .sort((a, b) => a.priority - b.priority)

  for (const rule of sorted) {
    if (doesRuleMatch(description, rule.pattern)) {
      return rule
    }
  }
  return null
}

/**
 * Calcola uno score di specificità per ordinare automaticamente nuove regole
 * (pattern più lunghi / multi-parola prima di pattern corti generici).
 */
export function getPatternSpecificityScore(pattern: string): number {
  const norm = normalizeTextForRule(pattern, true)
  const wordCount = norm ? norm.split(' ').length : 0
  return wordCount * 100 + norm.length
}

/**
 * Propone automaticamente un testo pulito per una nuova regola partendo
 * dalla descrizione originale della banca (togliendo numeri, date, codici e rumore).
 */
export function suggestRulePatternFromDescription(description: string): string {
  const cleaned = normalizeTextForRule(description, false)
  if (!cleaned) {
    return normalizeTextForRule(description, true).slice(0, 24)
  }

  const tokens = cleaned
    .split(' ')
    .filter((t) => t.length >= 2 && !BANK_STOP_WORDS.has(t))

  if (tokens.length === 0) {
    // Fallback: prendi i primi 2 token non stop-word ignorando lunghezza minima
    const fallback = cleaned
      .split(' ')
      .filter((t) => !BANK_STOP_WORDS.has(t))
      .slice(0, 2)
    return fallback.join(' ') || cleaned.split(' ').slice(0, 2).join(' ')
  }

  // Prendi fino a 2 token significativi (es. "just eat", "ntflx", "esselunga")
  return tokens.slice(0, 2).join(' ')
}
