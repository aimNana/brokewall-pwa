import { describe, expect, it } from 'vitest'
import {
  formatCurrencyCents,
  formatShortItalianDate,
  parseItalianAmountToCents,
} from '../format'
import { parseQuickMovementInput } from '../quickEntry'

describe('formatCurrencyCents', () => {
  it('formatta gli importi nello standard italiano con separatore migliaia e virgola', () => {
    expect(formatCurrencyCents(123456)).toBe('1.234,56 €')
    expect(formatCurrencyCents(1500)).toBe('15,00 €')
    expect(formatCurrencyCents(5)).toBe('0,05 €')
    expect(formatCurrencyCents(123456, { signedExpense: true })).toBe('-1.234,56 €')
    expect(formatCurrencyCents(1500, { showPlus: true })).toBe('+15,00 €')
  })
})

describe('parseItalianAmountToCents', () => {
  it('supporta numeri interi, virgola, punto migliaia e simbolo euro', () => {
    expect(parseItalianAmountToCents('15')).toBe(1500)
    expect(parseItalianAmountToCents('15,5')).toBe(1550)
    expect(parseItalianAmountToCents('15,50')).toBe(1550)
    expect(parseItalianAmountToCents('1.234,56')).toBe(123456)
    expect(parseItalianAmountToCents('€ 42,90')).toBe(4290)
    expect(parseItalianAmountToCents('15.50')).toBe(1550)
    expect(parseItalianAmountToCents('0')).toBeNull()
    expect(parseItalianAmountToCents('abc')).toBeNull()
  })
})

describe('parseQuickMovementInput', () => {
  it('estrae nome e importo da input rapidi con o senza trattino', () => {
    expect(parseQuickMovementInput('Just Eat - 15')).toEqual({
      name: 'Just Eat',
      amountCents: 1500,
      inferredType: null,
    })
    expect(parseQuickMovementInput('Just Eat -15')).toEqual({
      name: 'Just Eat',
      amountCents: 1500,
      inferredType: 'expense',
    })
    expect(parseQuickMovementInput('just eat 15')).toEqual({
      name: 'just eat',
      amountCents: 1500,
      inferredType: null,
    })
    expect(parseQuickMovementInput('Spesa Lidl 42,35 €')).toEqual({
      name: 'Spesa Lidl',
      amountCents: 4235,
      inferredType: null,
    })
    expect(parseQuickMovementInput('+Rimborso 20')).toEqual({
      name: 'Rimborso',
      amountCents: 2000,
      inferredType: 'income',
    })
    expect(parseQuickMovementInput('Spesa senza importo')).toEqual({
      name: 'Spesa senza importo',
      amountCents: null,
      inferredType: null,
    })
  })
})

describe('formatShortItalianDate', () => {
  it('formatta date ISO in italiano breve', () => {
    expect(formatShortItalianDate('2026-12-10')).toBe('10 dic 2026')
  })
})
