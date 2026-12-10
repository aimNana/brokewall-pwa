import type { FlowKind } from '../db/types'
import { parseItalianAmountToCents } from './format'

export interface ParsedQuickInput {
  name: string
  amountCents: number | null
  inferredType: FlowKind | null
}

/**
 * Interpreta input rapidi tipo:
 * - "Just Eat - 15"
 * - "just eat 15,50"
 * - "just eat 15 €"
 * - "+Rimborso 25"
 * Se non riconosce un importo finale valido, lascia amountCents = null.
 */
export function parseQuickMovementInput(raw: string): ParsedQuickInput {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { name: '', amountCents: null, inferredType: null }
  }

  const match = trimmed.match(
    /^(.*?)(?:\s+-\s+|\s+)([+-])?\s*€?\s*(\d+(?:[.,]\d{1,3})*)\s*€?$/,
  )

  if (!match) {
    return { name: trimmed, amountCents: null, inferredType: null }
  }

  const candidateName = match[1].replace(/^\+\s*/, '').trim()
  const sign = match[2] ?? (trimmed.startsWith('+') ? '+' : '')
  const amountRaw = match[3]

  if (!candidateName || !/[a-zA-ZÀ-ÿ]/.test(candidateName)) {
    return { name: trimmed, amountCents: null, inferredType: null }
  }

  const amountCents = parseItalianAmountToCents(amountRaw)
  if (amountCents === null) {
    return { name: trimmed, amountCents: null, inferredType: null }
  }

  let inferredType: FlowKind | null = null
  if (sign === '+') inferredType = 'income'
  else if (sign === '-') inferredType = 'expense'

  return {
    name: candidateName,
    amountCents,
    inferredType,
  }
}

export function normalizeTextForKey(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildDedupKey(
  date: string,
  type: FlowKind,
  amountCents: number,
  originalDescription: string,
): string {
  return `${date}|${type}|${amountCents}|${normalizeTextForKey(originalDescription)}`
}
