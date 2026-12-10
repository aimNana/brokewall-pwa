import { describe, expect, it } from 'vitest'
import { buildPresetRules } from '../../db/seed'
import {
  doesRuleMatch,
  findMatchingRule,
  normalizeTextForRule,
  suggestRulePatternFromDescription,
} from '../rulesEngine'

describe('normalizeTextForRule e doesRuleMatch', () => {
  it('ignora maiuscole, accenti, numeri, codici e punteggiatura rumorosa', () => {
    expect(
      normalizeTextForRule('PAGAMENTO POS 10/12/2026 *NTFLX.COM* AB12CD34'),
    ).toBe('pagamento pos ntflx com')

    expect(
      doesRuleMatch('JUST-EAT.IT*294810 MILANO', 'just eat'),
    ).toBe(true)

    expect(
      doesRuleMatch('Caffè Borbone 123', 'caffe'),
    ).toBe(true)
  })

  it('evita falsi positivi sui pattern corti (<= 3 caratteri)', () => {
    expect(doesRuleMatch('ULTIMO GIORNO DEL MESE', 'tim')).toBe(false)
    expect(doesRuleMatch('RICARICA TIM 15 EUR', 'tim')).toBe(true)
    expect(doesRuleMatch('PASTA BARILLA 2,50', 'bar')).toBe(false)
    expect(doesRuleMatch('BAR ROMA COLAZIONE', 'bar')).toBe(true)
  })

  it('fa vincere la regola più specifica nei preset (amazon prime > amazon)', () => {
    const presetRules = buildPresetRules()
    const primeMatch = findMatchingRule(
      'PAGAMENTO AMAZON PRIME VIDEO 4,99',
      'expense',
      presetRules,
    )
    const shopMatch = findMatchingRule(
      'AMZN MKTP IT*99123 AMAZON',
      'expense',
      presetRules,
    )

    expect(primeMatch?.subcategoryId).toBe('sub-abb-altri')
    expect(shopMatch?.subcategoryId).toBe('sub-shopping-amazon')
  })

  it('distingue PayPal uscita da PayPal entrata', () => {
    const presetRules = buildPresetRules()
    const exp = findMatchingRule('PAYPAL *NEGOZIO', 'expense', presetRules)
    const inc = findMatchingRule('PAYPAL TRANSFER', 'income', presetRules)

    expect(exp?.categoryId).toBe('cat-altri')
    expect(exp?.subcategoryId).toBe('sub-altri-paypal')
    expect(inc?.categoryId).toBe('inc-paypal')
  })
})

describe('suggestRulePatternFromDescription', () => {
  it('propone la parte significativa ripulita da rumore bancario, date e codici', () => {
    expect(
      suggestRulePatternFromDescription(
        'PAGAMENTO POS 10/12/2026 *NTFLX.COM* 991234 MILANO',
      ),
    ).toBe('ntflx')

    expect(
      suggestRulePatternFromDescription(
        'ADDEBITO SDD ENEL ENERGIA COD.88321',
      ),
    ).toBe('enel energia')
  })
})
